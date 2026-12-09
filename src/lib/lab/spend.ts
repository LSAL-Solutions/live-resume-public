// The Lab's Haiku spend, counted per UTC day and kept past a restart.
//
// Where it persists. The site has no database and no volume of its own: the Deployment's root filesystem is read-only,
// and its one emptyDir (/tmp) goes with the pod, which every merge to main replaces. What the site can reach is the agent
// server's key-value store (Agent Protocol `/store/items`, backed by the server's Postgres), inside the tenant its
// platform key names. The ledger keeps one row per site process, `[tenant, "site-lab", "spend", <day>] / <instance>`, and
// the day's total is the sum of every instance's row. Each process writes only its own row, so a new pod loading while the
// old one drains can never overwrite the other's count (a read-modify-write on one shared row could). A pod that can't
// read the day's rows fails closed: Haiku is off until it can, and the Lab runs Super only.
//
// What a run costs is counted from the stream's `usage_metadata` (pricing.ts). A run reserves a little before it starts,
// so a burst of concurrent runs can't pass the cap between one finishing and the next starting; it settles for what it
// really cost, or for a floor when it was cut off before any usage arrived.

export type SpendRow = { spent_usd: number; haiku_runs: number; super_runs: number; pairs: number; updated_at: string };
export type DayRows = Record<string, SpendRow>;

export interface SpendStore {
  /** Every instance's row for `day`, by instance id. */
  load(day: string): Promise<DayRows>;
  save(day: string, instance: string, row: SpendRow): Promise<void>;
}

type Fetch = typeof fetch;
const JSON_HEADERS = { "content-type": "application/json", accept: "application/json" };

/** The agent server's store as the Lab's `SpendStore`. The key is the site's platform key; the namespace starts with its tenant. */
export class AgentServerStore implements SpendStore {
  private readonly fetcher: Fetch;
  private readonly server: { url: string; key: string; tenant: string };

  constructor(fetcher: Fetch, server: { url: string; key: string; tenant: string }) {
    this.fetcher = fetcher;
    this.server = server;
  }

  private headers() {
    return { ...JSON_HEADERS, authorization: `Bearer ${this.server.key}` };
  }
  private namespace(day: string) {
    return [this.server.tenant, "site-lab", "spend", day];
  }

  async load(day: string): Promise<DayRows> {
    const res = await this.fetcher(`${this.server.url}/store/items/search`, {
      method: "POST", headers: this.headers(), signal: AbortSignal.timeout(8_000),
      body: JSON.stringify({ namespace_prefix: this.namespace(day), limit: 500 }),
    });
    if (!res.ok) throw new Error(`store search ${res.status}`);
    const body = (await res.json()) as { items?: { key: string; value: SpendRow }[] };
    const rows: DayRows = {};
    for (const item of body.items ?? []) if (item?.key && item.value && typeof item.value.spent_usd === "number") rows[item.key] = item.value;
    return rows;
  }

  async save(day: string, instance: string, row: SpendRow): Promise<void> {
    const res = await this.fetcher(`${this.server.url}/store/items`, {
      method: "PUT", headers: this.headers(), signal: AbortSignal.timeout(8_000),
      body: JSON.stringify({ namespace: this.namespace(day), key: instance, value: row }),
    });
    if (!res.ok) throw new Error(`store put ${res.status}`);
  }
}

export type Reservation = { id: number; usd: number };
export type HaikuState = "open" | "capped" | "unavailable";

const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const empty = (now: number): SpendRow => ({ spent_usd: 0, haiku_runs: 0, super_runs: 0, pairs: 0, updated_at: new Date(now).toISOString() });
const round = (usd: number) => Math.round(usd * 1e6) / 1e6;

export class SpendLedger {
  private readonly store: SpendStore;
  readonly instance: string;
  readonly limitUsd: number;
  readonly reserveUsd: number;
  readonly floorUsd: number;
  private readonly clock: () => number;
  private readonly log: (message: string) => void;
  private day = "";
  private own: SpendRow = empty(0);
  private others = { spent_usd: 0, pairs: 0 };
  private loaded = false;
  private loadedAt = 0;
  private retryAt = 0;
  private reserved = new Map<number, number>();
  private nextId = 1;
  private saving: Promise<void> = Promise.resolve();
  private loading: Promise<void> | null = null;

  constructor(
    store: SpendStore,
    opts: { instance: string; limitUsd: number; reserveUsd: number; floorUsd: number; now?: () => number; log?: (m: string) => void },
  ) {
    this.store = store;
    this.instance = opts.instance;
    this.limitUsd = opts.limitUsd;
    this.reserveUsd = opts.reserveUsd;
    this.floorUsd = opts.floorUsd;
    this.clock = opts.now ?? Date.now;
    this.log = opts.log ?? ((m) => console.error(m));
  }

  /** Load the day's rows when the day has changed, or every 30 seconds to take in another instance's count. */
  async ensure(): Promise<void> {
    const now = this.clock();
    const day = dayOf(now);
    if (this.day === day && this.loaded && now - this.loadedAt < 30_000) return;
    if (this.day !== day) {
      this.day = day;
      this.own = empty(now);
      this.others = { spent_usd: 0, pairs: 0 };
      this.loaded = false;
      this.reserved.clear();
    }
    if (!this.loaded && now < this.retryAt) return;
    this.loading ??= this.refresh(day, now).finally(() => (this.loading = null));
    await this.loading;
  }

  private async refresh(day: string, now: number) {
    try {
      const rows = await this.store.load(day);
      const mine = rows[this.instance];
      if (mine && mine.spent_usd > this.own.spent_usd) this.own = mine; // this process restarted inside the day (a container restart)
      this.others = Object.entries(rows).filter(([k]) => k !== this.instance).reduce(
        (t, [, r]) => ({ spent_usd: t.spent_usd + r.spent_usd, pairs: t.pairs + r.pairs }), { spent_usd: 0, pairs: 0 });
      this.loaded = true;
      this.loadedAt = now;
    } catch (e) {
      this.loadedAt = now;
      this.retryAt = now + 30_000;
      if (!this.loaded || this.day !== day) this.loaded = false;
      this.log(`lab spend: the day's counter can't be read (${(e as Error).message}); Haiku stays off until it can`);
    }
  }

  get spentUsd(): number {
    return round(this.others.spent_usd + this.own.spent_usd);
  }
  get reservedUsd(): number {
    let total = 0;
    for (const usd of this.reserved.values()) total += usd;
    return round(total);
  }
  get pairsToday(): number {
    return this.others.pairs + this.own.pairs;
  }

  /** Whether Haiku may run now: `open`, `capped` (the day's $ are spent) or `unavailable` (the counter can't be read). */
  async haiku(): Promise<HaikuState> {
    await this.ensure();
    if (!this.loaded) return "unavailable";
    return this.spentUsd + this.reservedUsd + this.reserveUsd > this.limitUsd ? "capped" : "open";
  }

  /** Hold `reserveUsd` for a Haiku run, or null when the cap (or the counter) says no. */
  async reserve(): Promise<Reservation | null> {
    if ((await this.haiku()) !== "open") return null;
    const id = this.nextId++;
    this.reserved.set(id, this.reserveUsd);
    return { id, usd: this.reserveUsd };
  }

  /** End a reservation and count what the run cost. A run cut off before any usage arrived costs at least the floor. */
  async settle(reservation: Reservation, actualUsd: number, cutOff = false): Promise<void> {
    this.reserved.delete(reservation.id);
    const usd = actualUsd > 0 ? actualUsd : cutOff ? this.floorUsd : 0;
    this.own = { ...this.own, spent_usd: round(this.own.spent_usd + usd), haiku_runs: this.own.haiku_runs + 1, updated_at: new Date(this.clock()).toISOString() };
    await this.persist();
  }

  /** End a reservation that never ran. */
  async release(reservation: Reservation): Promise<void> {
    this.reserved.delete(reservation.id);
  }

  /** A run has started (a pair, or Super alone), counted whether or not Haiku was in it. */
  async notePair(): Promise<void> {
    this.own = { ...this.own, pairs: this.own.pairs + 1, super_runs: this.own.super_runs + 1, updated_at: new Date(this.clock()).toISOString() };
    await this.persist();
  }

  private persist(): Promise<void> {
    const day = this.day;
    const row = this.own;
    this.saving = this.saving.then(() => this.store.save(day, this.instance, row)).catch((e) => {
      this.log(`lab spend: the counter was not saved (${(e as Error).message}); the next save writes the whole row`);
    });
    return this.saving;
  }

  snapshot() {
    return { day: this.day, spent_usd: this.spentUsd, limit_usd: this.limitUsd, pairs: this.pairsToday, counter_ok: this.loaded };
  }
}
