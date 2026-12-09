import assert from "node:assert/strict";
import { test } from "node:test";
import { SpendLedger, type DayRows, type SpendRow, type SpendStore } from "./spend.ts";

// A store that keeps rows by day and instance, as the agent server's does, and can be made to fail.
class MemoryStore implements SpendStore {
  rows: Record<string, DayRows> = {};
  failLoad = false;
  failSave = false;
  saves = 0;
  async load(day: string) {
    if (this.failLoad) throw new Error("down");
    return structuredClone(this.rows[day] ?? {});
  }
  async save(day: string, instance: string, row: SpendRow) {
    if (this.failSave) throw new Error("down");
    this.saves += 1;
    (this.rows[day] ??= {})[instance] = structuredClone(row);
  }
}
const T = Date.parse("2026-12-08T12:00:00Z");
const opts = (over: Partial<ConstructorParameters<typeof SpendLedger>[1]> = {}) => ({ instance: "a", limitUsd: 20, reserveUsd: 0.02, floorUsd: 0.002, now: () => T, log: () => {}, ...over });

test("a Haiku run reserves, settles for what it cost, and the day's spend is persisted", async () => {
  const store = new MemoryStore();
  const ledger = new SpendLedger(store, opts());
  const r = (await ledger.reserve())!;
  assert.ok(r);
  assert.equal(ledger.reservedUsd, 0.02);
  await ledger.settle(r, 0.00226);
  assert.equal(ledger.reservedUsd, 0);
  assert.equal(ledger.spentUsd, 0.00226);
  assert.equal(store.rows["2026-12-08"].a.spent_usd, 0.00226);
  assert.equal(store.rows["2026-12-08"].a.haiku_runs, 1);
});

test("at $20 Haiku is capped: the reservation counts too, so concurrent runs can't pass it", async () => {
  const store = new MemoryStore();
  store.rows["2026-12-08"] = { old: { spent_usd: 19.95, haiku_runs: 100, super_runs: 100, pairs: 100, updated_at: "" } };
  const ledger = new SpendLedger(store, opts());
  assert.equal(await ledger.haiku(), "open");
  const a = (await ledger.reserve())!;
  const b = (await ledger.reserve())!;
  assert.ok(a && b, "19.95 + 2 x 0.02 fits under $20");
  assert.equal(await ledger.reserve(), null, "19.95 + 3 x 0.02 does not");
  assert.equal(await ledger.haiku(), "capped");
  await ledger.settle(a, 0.001);
  await ledger.settle(b, 0.001);
  assert.equal(await ledger.haiku(), "open");
});

test("a restart keeps the count: a new process sums every instance's row, and never overwrites the old one's", async () => {
  const store = new MemoryStore();
  const first = new SpendLedger(store, opts({ instance: "pod-1" }));
  await first.settle((await first.reserve())!, 3);
  const second = new SpendLedger(store, opts({ instance: "pod-2" }));
  assert.equal(await second.haiku(), "open");
  assert.equal(second.spentUsd, 3, "the new pod starts from what the old one counted");
  await second.settle((await second.reserve())!, 2);
  await first.settle((await first.reserve())!, 1); // the old pod, still draining, writes its own row
  assert.equal(store.rows["2026-12-08"]["pod-1"].spent_usd, 4);
  assert.equal(store.rows["2026-12-08"]["pod-2"].spent_usd, 2);
  const third = new SpendLedger(store, opts({ instance: "pod-3" }));
  await third.ensure();
  assert.equal(third.spentUsd, 6);
});

test("a container restart in the same pod picks its own row back up", async () => {
  const store = new MemoryStore();
  const a = new SpendLedger(store, opts({ instance: "same" }));
  await a.settle((await a.reserve())!, 1.5);
  const b = new SpendLedger(store, opts({ instance: "same" }));
  await b.ensure();
  assert.equal(b.spentUsd, 1.5);
});

test("when the counter can't be read, Haiku stays off (fails closed), then comes back", async () => {
  const store = new MemoryStore();
  store.failLoad = true;
  let now = T;
  const ledger = new SpendLedger(store, opts({ now: () => now }));
  assert.equal(await ledger.haiku(), "unavailable");
  assert.equal(await ledger.reserve(), null);
  store.failLoad = false;
  assert.equal(await ledger.haiku(), "unavailable", "it waits 30 seconds before trying again");
  now += 31_000;
  assert.equal(await ledger.haiku(), "open");
});

test("a failed save is kept in memory and written whole on the next one", async () => {
  const store = new MemoryStore();
  const ledger = new SpendLedger(store, opts());
  store.failSave = true;
  await ledger.settle((await ledger.reserve())!, 1);
  assert.deepEqual(store.rows, {});
  store.failSave = false;
  await ledger.settle((await ledger.reserve())!, 1);
  assert.equal(store.rows["2026-12-08"].a.spent_usd, 2);
});

test("a run cut off before any usage arrived costs the floor; the day rolls over at 00:00 UTC", async () => {
  const store = new MemoryStore();
  let now = Date.parse("2026-12-08T23:59:00Z");
  const ledger = new SpendLedger(store, opts({ now: () => now }));
  await ledger.settle((await ledger.reserve())!, 0, true);
  assert.equal(ledger.spentUsd, 0.002);
  now = Date.parse("2026-12-09T00:00:30Z");
  assert.equal(await ledger.haiku(), "open");
  assert.equal(ledger.spentUsd, 0, "a new day starts at zero");
  assert.equal(ledger.snapshot().day, "2026-12-09");
});
