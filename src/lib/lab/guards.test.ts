import assert from "node:assert/strict";
import { test } from "node:test";
import { SlidingCounter, Slots, cookieValue, signSession, verifySession, visitorHash } from "./guards.ts";

test("a sliding counter: the limit, the wait, and nothing counted by a peek", () => {
  const c = new SlidingCounter(2, 1000);
  assert.equal(c.peek("a", 0), null);
  c.hit("a", 0);
  c.hit("a", 100);
  assert.equal(c.peek("a", 200), 800); // until the first hit leaves the window
  assert.equal(c.peek("b", 200), null, "another visitor has their own count");
  assert.equal(c.peek("a", 900), 100);
  assert.equal(c.peek("a", 1001), null, "the first hit has left the window; one is still in, one more fits");
});

test("slots: up to max at once, a queue behind them, a wait that times out", async () => {
  const slots = new Slots(1, 1);
  const first = await slots.acquire(0);
  assert.ok(first);
  assert.equal(await slots.acquire(0), null, "no wait asked, none given");
  const positions: number[] = [];
  const waiting = slots.acquire(1000, undefined, (p) => positions.push(p));
  assert.deepEqual(positions, [1]);
  assert.equal(await slots.acquire(1000), null, "the queue holds one");
  first!();
  const second = await waiting;
  assert.ok(second, "the queued run takes the slot when it frees");
  assert.equal(slots.busy, 1);
  const late = slots.acquire(20);
  assert.equal(await late, null, "a wait that runs out gives up");
  assert.equal(slots.queued, 0);
  second!();
  second!(); // releasing twice frees once
  assert.equal(slots.busy, 0);
});

test("slots: an aborted wait leaves the queue", async () => {
  const slots = new Slots(1, 2);
  const held = await slots.acquire(0);
  const ctl = new AbortController();
  const waiting = slots.acquire(10_000, ctl.signal);
  assert.equal(slots.queued, 1);
  ctl.abort();
  assert.equal(await waiting, null);
  assert.equal(slots.queued, 0);
  held!();
});

test("a session: signed, bound to its visitor, short-lived, and tamper-proof", () => {
  const key = "platform-key";
  const vis = visitorHash(key, "203.0.113.9");
  const token = signSession(key, { sid: "abc", vis, iat: 1000, exp: 2800 });
  assert.equal(verifySession(key, token, vis, 1500)?.sid, "abc");
  assert.equal(verifySession(key, token, vis, 2800), null, "expired");
  assert.equal(verifySession(key, token, visitorHash(key, "203.0.113.10"), 1500), null, "another address");
  assert.equal(verifySession("other-key", token, vis, 1500), null, "another key");
  const [body, sig] = token.split(".");
  const forged = Buffer.from(JSON.stringify({ sid: "abc", vis, iat: 1000, exp: 9_999_999 })).toString("base64url");
  assert.equal(verifySession(key, `${forged}.${sig}`, vis, 1500), null, "a longer life, same signature");
  assert.equal(verifySession(key, `${body}.${sig}.x`, vis, 1500), null);
  assert.equal(verifySession(key, "", vis, 1500), null);
  assert.equal(verifySession(key, undefined, vis, 1500), null);
});

test("the visitor hash never holds the address", () => {
  const v = visitorHash("k", "203.0.113.9");
  assert.match(v, /^[0-9a-f]{16}$/);
  assert.ok(!v.includes("203"));
});

test("cookies are read by name", () => {
  assert.equal(cookieValue("a=1; lab_session=xyz; b=2", "lab_session"), "xyz");
  assert.equal(cookieValue("a=1", "lab_session"), undefined);
  assert.equal(cookieValue(null, "lab_session"), undefined);
});
