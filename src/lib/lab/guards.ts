// The guards that need no network, shared by the Lab (lab.ts) and Ask's chat (lib/ask-guard.ts): sliding-window counters
// (per visitor, per session, everyone), a counter that starts over at 00:00 UTC, the slots runs go in with a short queue in
// front of them, the signed session cookie a Turnstile pass buys, and a size-limited JSON body reader. Pure; the clock is a
// parameter so tests can move it.
import { createHmac, timingSafeEqual } from "node:crypto";

// ---- counters -----------------------------------------------------------------------------------------------------

/** At most `max` hits per key in any `windowMs`. `peek` says whether a hit would pass without counting it, so a request
 *  checks every counter first and only then hits them all: one that fails one limit uses none of the others. */
export class SlidingCounter {
  private readonly seen = new Map<string, number[]>();
  readonly max: number;
  readonly windowMs: number;

  constructor(max: number, windowMs: number) {
    this.max = max;
    this.windowMs = windowMs;
  }

  private recent(key: string, now: number): number[] {
    const kept = (this.seen.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (kept.length) this.seen.set(key, kept);
    else this.seen.delete(key);
    return kept;
  }

  /** `null` when a hit passes; otherwise how many milliseconds until it would. */
  peek(key: string, now: number): number | null {
    const kept = this.recent(key, now);
    if (kept.length < this.max) return null;
    return Math.max(1, kept[kept.length - this.max] + this.windowMs - now);
  }

  hit(key: string, now: number): void {
    if (this.seen.size > 5_000) this.seen.clear();
    this.seen.set(key, [...this.recent(key, now), now]);
  }
}

/** A count per key that starts over at 00:00 UTC, not a window that slides: "60 a day" is the UTC day's. `cost` lets one key
 *  count something other than hits (the spend counter adds each run's estimated cost, in whole units). */
export class DayCounter {
  readonly max: number;
  private day = -1;
  private readonly used = new Map<string, number>();

  constructor(max: number) {
    this.max = max;
  }

  private roll(now: number) {
    const day = Math.floor(now / 86_400_000);
    if (day !== this.day) {
      this.day = day;
      this.used.clear();
    }
  }

  /** `null` when `cost` more fits today; otherwise how many milliseconds until 00:00 UTC, when the count starts over. */
  peek(key: string, now: number, cost = 1): number | null {
    this.roll(now);
    if ((this.used.get(key) ?? 0) + cost <= this.max) return null;
    return Math.max(1, (this.day + 1) * 86_400_000 - now);
  }

  hit(key: string, now: number, cost = 1): void {
    this.roll(now);
    if (this.used.size > 5_000) this.used.clear();
    this.used.set(key, (this.used.get(key) ?? 0) + cost);
  }
}

// ---- slots and a queue ----------------------------------------------------------------------------------------------

/** `max` runs at once; up to `queueMax` more wait for a slot, each for at most the `waitMs` it was given. */
export class Slots {
  readonly max: number;
  readonly queueMax: number;
  private running = 0;
  private readonly waiting: { grant: () => void }[] = [];

  constructor(max: number, queueMax: number) {
    this.max = max;
    this.queueMax = queueMax;
  }

  get busy() {
    return this.running;
  }
  get queued() {
    return this.waiting.length;
  }

  /** A release function once a slot is yours; `null` when the queue is full, `waitMs` passed, or `signal` aborted. */
  acquire(waitMs: number, signal?: AbortSignal, onQueued?: (position: number) => void): Promise<(() => void) | null> {
    const release = () => {
      let released = false;
      return () => {
        if (released) return;
        released = true;
        this.running -= 1;
        this.waiting.shift()?.grant();
      };
    };
    if (signal?.aborted) return Promise.resolve(null);
    if (this.running < this.max) {
      this.running += 1;
      return Promise.resolve(release());
    }
    if (this.waiting.length >= this.queueMax || waitMs <= 0) return Promise.resolve(null);
    return new Promise((resolve) => {
      let done = false;
      const entry = {
        grant: () => {
          if (done) return;
          done = true;
          cleanup();
          this.running += 1;
          resolve(release());
        },
      };
      const leave = () => {
        if (done) return;
        done = true;
        cleanup();
        const at = this.waiting.indexOf(entry);
        if (at >= 0) this.waiting.splice(at, 1);
        resolve(null);
      };
      const timer = setTimeout(leave, waitMs);
      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", leave);
      };
      signal?.addEventListener("abort", leave, { once: true });
      this.waiting.push(entry);
      onQueued?.(this.waiting.length);
    });
  }
}

// ---- the session cookie ---------------------------------------------------------------------------------------------

// A Turnstile pass buys a session: a signed, short-lived cookie that names the visitor it was issued to (a keyed hash of
// their address) and a random id the per-session budget counts under. Stateless, so a deploy doesn't end sessions; the
// key is derived from the agent server key, so it is never a second secret to keep, and rotating one rotates the other.
export type Session = { sid: string; vis: string; iat: number; exp: number };

// `purpose` keeps one key's sessions apart: a session the Lab signed is not one Ask's chat will take, nor the reverse.
export const LAB_SESSION = "lab-session-v1";

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const macKey = (secret: string, purpose: string) => createHmac("sha256", secret).update(purpose).digest();
const mac = (secret: string, body: string, purpose: string) => createHmac("sha256", macKey(secret, purpose)).update(body).digest();

export function signSession(secret: string, session: Session, purpose = LAB_SESSION): string {
  const body = b64url(JSON.stringify(session));
  return `${body}.${b64url(mac(secret, body, purpose))}`;
}

export function verifySession(secret: string, token: string | null | undefined, visitor: string, nowS: number, purpose = LAB_SESSION): Session | null {
  if (!token || token.length > 512) return null;
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra !== undefined) return null;
  const want = mac(secret, body, purpose);
  const got = Buffer.from(signature, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const s = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Session;
    if (typeof s.sid !== "string" || typeof s.vis !== "string" || typeof s.exp !== "number" || typeof s.iat !== "number") return null;
    if (s.exp <= nowS || s.vis !== visitor) return null;
    return s;
  } catch {
    return null;
  }
}

export function cookieValue(header: string | null, name: string): string | undefined {
  for (const part of (header ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
}

/** A keyed hash of where a visitor comes from: what the agent server and the session carry, never the address. */
export const visitorHash = (secret: string, visitor: string) => createHmac("sha256", secret).update(`lab-visitor:${visitor}`).digest("hex").slice(0, 16);

// ---- a request's JSON body ------------------------------------------------------------------------------------------

/** A request's body as a JSON object, read no further than `max` bytes (a chunked body has no length to trust). */
export async function readJsonBody(request: Request, max: number): Promise<{ ok: true; value: Record<string, unknown> } | { ok: false; reason: "too_large" | "bad_request" }> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > max) return { ok: false, reason: "too_large" };
  if (!request.body) return { ok: false, reason: "bad_request" };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      void reader.cancel();
      return { ok: false, reason: "too_large" };
    }
    chunks.push(value);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return { ok: true, value: parsed };
  } catch {
    /* falls through */
  }
  return { ok: false, reason: "bad_request" };
}
