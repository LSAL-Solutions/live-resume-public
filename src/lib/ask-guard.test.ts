import assert from "node:assert/strict";
import { test } from "node:test";
import { AskGuard, COOKIE, DEFAULTS, holdWhile, type AskConfig, type AskLimits } from "./ask-guard.ts";
import { BUSY, REFUSALS } from "./ask-run.ts";
import { DayCounter, signSession, visitorHash } from "./lab/guards.ts";

// Ask's chat guard, driven directly: a stub for Cloudflare's siteverify and a clock the tests move. Nothing leaves this process.
const KEY = "platform-key-for-tests";
const HOST = "lcoleman.myliveresi.com";
const IP = "203.0.113.9";
const SITE = `https://${HOST}/api/agent`;
const T1 = "11111111-1111-4111-8111-111111111111";
const T2 = "22222222-2222-4222-8222-222222222222";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const NOON = Date.UTC(2026, 11, 8, 12, 0, 0);

let now = NOON;
let siteverify: Record<string, unknown> | "unreachable" = { success: true, action: "ask", hostname: HOST };
const verifies: URLSearchParams[] = [];

const stub: typeof fetch = async (_input, init) => {
  verifies.push(init!.body as URLSearchParams);
  if (siteverify === "unreachable") throw new Error("unreachable");
  return Response.json(siteverify);
};

// Every limit high enough to stay out of the way, so a test sets the one it is about.
const HUGE: AskLimits = {
  ...DEFAULTS.limits, sessionRuns: 1e6, threadRuns: 1e6, addressBurst: 1e6, addressDay: 1e6, addressThreads: 1e6, addressReads: 1e6,
  addressSessions: 1e6, globalDay: 1e6, dailyUsd: 1e6, slots: 1e6, queue: 0, queueWaitMs: 20, holdMs: 60_000,
};
const COUNTERS = ["sessionRuns", "threadRuns", "addressBurst", "addressDay", "globalDay", "spend"] as const;

function make(limits: Partial<AskLimits> | "defaults" = {}, over: Partial<AskConfig> = {}) {
  now = NOON;
  siteverify = { success: true, action: "ask", hostname: HOST };
  verifies.length = 0;
  const cfg: AskConfig = {
    key: KEY, turnstile: { siteKey: "site-key", secret: "turnstile-secret" }, allowedHosts: [HOST], sessionTtlS: DEFAULTS.sessionTtlS,
    limits: limits === "defaults" ? { ...DEFAULTS.limits, queue: 0, queueWaitMs: 20 } : { ...HUGE, ...limits }, ...over,
  };
  return new AskGuard(cfg, { fetch: stub, now: () => now });
}

const request = (path: string, cookie?: string, init: RequestInit = {}) =>
  new Request(`${SITE}${path}`, { method: "POST", ...init, headers: { ...(cookie ? { cookie } : {}), ...(init.headers as Record<string, string> | undefined) } });
const sessionRequest = (token: unknown = "a-token", host = HOST) =>
  new Request(`https://${host}/api/agent/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ "cf-turnstile-response": token }) });

/** A session for `ip`: the cookie a Turnstile pass buys, as a Cookie header. */
async function signIn(g: AskGuard, ip = IP): Promise<string> {
  const res = await g.startSession(sessionRequest(), ip);
  assert.equal(res.status, 200);
  return res.headers.get("set-cookie")!.split(";")[0];
}

const body = async (res: Response) => (await res.json()) as { code: string; message: string; retry_after_s: number | null };
async function refused(res: Response, status: number, code: string) {
  assert.equal(res.status, status);
  const b = await body(res);
  assert.equal(b.code, code);
  return b;
}
/** Admit a run on `thread` and, when it is admitted, let it go at once (a run that has ended). */
async function runs(g: AskGuard, cookie: string, thread = T1, ip = IP) {
  const a = await g.admitRun(request(`/threads/${thread}/runs/stream`, cookie), ip, thread);
  if (a.ok) a.release();
  return a;
}
const code = async (a: Awaited<ReturnType<typeof runs>>) => (a.ok ? "ok" : (await body(a.response)).code);
/** The refusal of a run that was refused. */
const denied = (a: Awaited<ReturnType<typeof runs>>): Response => {
  assert.ok(!a.ok, "the run was refused");
  return (a as { response: Response }).response;
};

/** A run from an address, session and thread nobody else uses: only the limits on everyone can stop it. */
async function stranger(g: AskGuard, i: number) {
  const ip = `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`;
  return runs(g, await signIn(g, ip), uuid(i), ip);
}

// ---- the defaults --------------------------------------------------------------------------------------------------

test("the defaults are the numbers Leo approved", () => {
  const l = DEFAULTS.limits;
  assert.deepEqual(
    [l.sessionRuns, l.threadRuns, l.addressBurst, l.addressDay, l.addressThreads, l.globalDay, l.dailyUsd, l.usdPerRun, l.slots, l.queue, l.queueWaitMs],
    [20, 12, 10, 60, 10, 1_500, 5, 0.004, 6, 6, 20_000],
  );
  assert.equal(DEFAULTS.sessionTtlS, 3600);
});

// ---- the session -----------------------------------------------------------------------------------------------------

test("a Turnstile pass buys an hour-long, signed, HttpOnly, SameSite=Strict cookie for /api/agent", async () => {
  const g = make();
  const res = await g.startSession(sessionRequest(), IP);
  assert.equal(res.status, 200);
  const cookie = res.headers.get("set-cookie")!;
  assert.match(cookie, new RegExp(`^${COOKIE}=[\\w-]+\\.[\\w-]+;`));
  for (const part of ["Path=/api/agent", "Max-Age=3600", "HttpOnly", "SameSite=Strict", "Secure"]) assert.ok(cookie.includes(part), part);
  assert.deepEqual(await res.json(), { ok: true, expires_at: Math.floor(NOON / 1000) + 3600 });
  assert.equal(res.headers.get("cache-control"), "no-store");
  // what Cloudflare was asked: the secret, the visitor's token and address
  assert.equal(verifies.length, 1);
  assert.deepEqual([verifies[0].get("secret"), verifies[0].get("response"), verifies[0].get("remoteip")], ["turnstile-secret", "a-token", IP]);
  // a dev server on localhost can't keep a Secure cookie on plain http in every browser
  const local = await g.startSession(sessionRequest("t", "localhost:4321"), "127.0.0.1");
  assert.ok(!local.headers.get("set-cookie")!.includes("Secure"));
});

test("the pass must come from Ask's widget (action ask), on our hostname, and be confirmed: it fails closed", async () => {
  const g = make();
  for (const answer of [
    { success: false, action: "ask", hostname: HOST },
    { success: true, action: "lab", hostname: HOST }, // the Lab's widget is not Ask's
    { success: true, action: "", hostname: HOST },
    { success: true, action: "ask", hostname: "example.com" },
    { success: true, action: "ask" },
    "unreachable" as const,
  ]) {
    siteverify = answer;
    const res = await g.startSession(sessionRequest(), IP);
    assert.equal(res.status, 400);
    assert.equal(res.headers.get("set-cookie"), null);
    assert.equal((await body(res)).code, "bot_check");
    now += 11 * 60_000; // out of the way of the session-start limit
  }
  siteverify = { success: true, action: "ask", hostname: HOST };
  for (const token of [null, "", 7, "x".repeat(2049)]) assert.equal((await g.startSession(sessionRequest(token), IP)).status, 400);
  assert.equal((await g.startSession(new Request(`${SITE}/session`, { method: "POST", body: "not json" }), IP)).status, 400);
  assert.equal((await g.startSession(new Request(`${SITE}/session`, { method: "POST", body: JSON.stringify({ token: "x".repeat(5000) }) }), IP)).status, 413);
});

test("a missing, forged, expired, borrowed or Lab-made session cookie is refused, and nothing is counted", async () => {
  const g = make("defaults");
  const good = await signIn(g);
  const token = good.slice(COOKIE.length + 1);
  const [payload, signature] = token.split(".");
  const vis = visitorHash(KEY, IP);
  const nowS = Math.floor(NOON / 1000);
  const forged = Buffer.from(JSON.stringify({ sid: "x", vis, iat: nowS, exp: nowS + 999_999 })).toString("base64url");
  const bad: [string, string | undefined][] = [
    ["no cookie", undefined],
    ["not a token", `${COOKIE}=nonsense`],
    ["a longer life, the same signature", `${COOKIE}=${forged}.${signature}`],
    ["an extra part", `${COOKIE}=${token}.x`],
    ["the wrong name", `lab_session=${token}`],
    ["another key", `${COOKIE}=${signSession("other-key", { sid: "x", vis, iat: nowS, exp: nowS + 600 }, "ask-session-v1")}`],
    ["the Lab's purpose", `${COOKIE}=${signSession(KEY, { sid: "x", vis, iat: nowS, exp: nowS + 600 })}`],
    ["expired", `${COOKIE}=${signSession(KEY, { sid: "x", vis, iat: nowS - 7200, exp: nowS - 1 }, "ask-session-v1")}`],
  ];
  assert.ok(payload);
  for (const [why, cookie] of bad) {
    const where = (extra: string) => `${why}: ${extra}`;
    const run = await g.admitRun(request(`/threads/${T1}/runs/stream`, cookie), IP, T1);
    assert.ok(!run.ok, where("run"));
    if (!run.ok) assert.equal((await body(run.response)).code, "session_required", where("run"));
    for (const refusal of [g.admitThread(request("/threads", cookie), IP), g.admitCancel(request("/cancel", cookie), IP), g.sessionRefusal(request("/x", cookie), IP)]) {
      assert.equal(refusal?.status, 401, where("other routes"));
    }
    assert.deepEqual(g.status(request("/", cookie), IP).session, null, where("status"));
  }
  // another address can't use the cookie it borrowed
  assert.equal((await g.admitRun(request(`/threads/${T1}/runs/stream`, good), "198.51.100.7", T1)).ok, false);
  assert.equal(g.admitThread(request("/threads", good), "198.51.100.7")?.status, 401);
  // and the real one still has every question it was given
  for (let i = 0; i < DEFAULTS.limits.addressBurst; i++) assert.equal(await code(await runs(g, good, uuid(i))), "ok");
  // after its hour it is gone
  now += 3600_000;
  assert.equal(g.sessionRefusal(request("/x", good), IP)?.status, 401);
  assert.equal((await body(g.sessionRefusal(request("/x", good), IP)!)).retry_after_s, null);
});

test("what the page is told: the site key, and whether this visitor has a session", async () => {
  const g = make();
  assert.deepEqual(g.status(request("/"), IP), { turnstile: { site_key: "site-key" }, session: null });
  const cookie = await signIn(g);
  assert.deepEqual(g.status(request("/", cookie), IP), { turnstile: { site_key: "site-key" }, session: { expires_at: Math.floor(NOON / 1000) + 3600 } });
});

test("session starts are limited per address: 6 in 10 minutes", async () => {
  const g = make("defaults");
  for (let i = 0; i < 6; i++) assert.equal((await g.startSession(sessionRequest(), IP)).status, 200);
  const b = await refused(await g.startSession(sessionRequest(), IP), 429, "session_rate");
  assert.ok(b.retry_after_s! > 0);
  assert.equal((await g.startSession(sessionRequest(), "198.51.100.7")).status, 200, "another address has its own count");
  now += 10 * 60_000 + 1;
  assert.equal((await g.startSession(sessionRequest(), IP)).status, 200);
});

test("without Turnstile configured, as the Lab without it, Ask on the agent server is off: every route answers 503", async () => {
  const g = make({}, { turnstile: null });
  assert.equal(g.on, false);
  assert.deepEqual(g.status(request("/"), IP), { turnstile: null, session: null });
  await refused(await g.startSession(sessionRequest(), IP), 503, "not_configured");
  const run = await g.admitRun(request(`/threads/${T1}/runs/stream`), IP, T1);
  assert.ok(!run.ok);
  if (!run.ok) await refused(run.response, 503, "not_configured");
  for (const r of [g.admitThread(request("/threads"), IP), g.admitRead(IP), g.admitCancel(request("/cancel"), IP)]) assert.equal(r?.status, 503);
  assert.equal(verifies.length, 0);
});

// ---- the limits ------------------------------------------------------------------------------------------------------

test("a session's 21st question is refused, and the 20th is not", async () => {
  const g = make({ sessionRuns: DEFAULTS.limits.sessionRuns });
  const cookie = await signIn(g);
  for (let i = 0; i < 20; i++) assert.equal(await code(await runs(g, cookie, uuid(i))), "ok", `question ${i + 1}`);
  const b = await refused(denied(await runs(g, cookie, uuid(99))), 429, "session_limit");
  assert.equal(b.retry_after_s, 3600, "until the session ends");
  assert.match(b.message, /20 questions/);
  // a new session starts the count again
  assert.equal(await code(await runs(g, await signIn(g), uuid(98))), "ok");
});

test("a conversation's 13th question is refused, and the 12th is not; another conversation is not", async () => {
  const g = make({ threadRuns: DEFAULTS.limits.threadRuns });
  const cookie = await signIn(g);
  for (let i = 0; i < 12; i++) assert.equal(await code(await runs(g, cookie, T1)), "ok", `question ${i + 1}`);
  const b = await refused(denied(await runs(g, cookie, T1)), 429, "thread_limit");
  assert.equal(b.retry_after_s, null);
  assert.match(b.message, /12 questions/);
  assert.match(b.message, /Start a new conversation/);
  assert.equal(REFUSALS.thread_limit, "fresh");
  assert.equal(await code(await runs(g, cookie, T1.toUpperCase())), "thread_limit", "a thread id is the same in any case");
  assert.equal(await code(await runs(g, cookie, T2)), "ok");
  now += 25 * 3600_000;
  assert.equal(await code(await runs(g, await signIn(g), T1)), "ok", "a conversation's count lasts a day");
});

test("an address's 11th question in 10 minutes is refused, and the 10th is not", async () => {
  const g = make({ addressBurst: DEFAULTS.limits.addressBurst });
  const cookie = await signIn(g);
  for (let i = 0; i < 10; i++) assert.equal(await code(await runs(g, cookie, uuid(i))), "ok", `question ${i + 1}`);
  const b = await refused(denied(await runs(g, cookie, uuid(10))), 429, "address_burst");
  assert.equal(b.retry_after_s, 600, "until the first of the ten leaves the window");
  assert.equal(await code(await stranger(g, 1)), "ok", "another address is not held up");
  now += 10 * 60_000;
  assert.equal(await code(await runs(g, cookie, uuid(11))), "ok", "the window has slid");
});

test("an address's 61st question in a UTC day is refused, and the 60th is not", async () => {
  const g = make({ addressDay: DEFAULTS.limits.addressDay });
  const cookie = await signIn(g);
  for (let i = 0; i < 60; i++) assert.equal(await code(await runs(g, cookie, uuid(i))), "ok", `question ${i + 1}`);
  const b = await refused(denied(await runs(g, cookie, uuid(60))), 429, "address_day");
  assert.equal(b.retry_after_s, 12 * 3600, "until 00:00 UTC");
  assert.equal(REFUSALS.address_day, "email");
});

test("everyone's 1,501st question in a UTC day is refused, and the 1,500th is not", async () => {
  const g = make({ globalDay: DEFAULTS.limits.globalDay });
  for (let i = 1; i <= 1_500; i++) assert.equal(await code(await stranger(g, i)), "ok", `question ${i}`);
  const b = await refused(denied(await stranger(g, 1_501)), 429, "global_day");
  assert.equal(b.retry_after_s, 12 * 3600);
  assert.equal(REFUSALS.global_day, "email");
});

test("the day's estimated spend: US$5 at US$0.004 a run is 1,250 runs, and the 1,251st is refused", async () => {
  const g = make({ dailyUsd: DEFAULTS.limits.dailyUsd, usdPerRun: DEFAULTS.limits.usdPerRun });
  for (let i = 1; i <= 1_250; i++) assert.equal(await code(await stranger(g, i)), "ok", `run ${i}`);
  await refused(denied(await stranger(g, 1_251)), 429, "global_spend");
  assert.equal(REFUSALS.global_spend, "email");
  // the cap and the estimate are settings: US$0.01 at US$0.004 is two runs, not three
  const small = make({ dailyUsd: 0.01, usdPerRun: 0.004 });
  assert.deepEqual([await code(await stranger(small, 1)), await code(await stranger(small, 2)), await code(await stranger(small, 3))], ["ok", "ok", "global_spend"]);
});

test("6 runs at once; 6 more wait for a slot up to 20 seconds; the 13th is turned away at once", async () => {
  const g = make({ slots: DEFAULTS.limits.slots, queue: DEFAULTS.limits.queue, queueWaitMs: DEFAULTS.limits.queueWaitMs });
  const cookie = await signIn(g);
  const held = [];
  for (let i = 0; i < 6; i++) {
    const a = await g.admitRun(request("/r", cookie), IP, uuid(i));
    assert.ok(a.ok, `run ${i + 1}`);
    if (a.ok) held.push(a);
  }
  assert.equal(g.slots.busy, 6);
  const waiting = [];
  for (let i = 6; i < 12; i++) waiting.push(g.admitRun(request("/r", cookie), IP, uuid(i)));
  assert.equal(g.slots.queued, 6);
  const turnedAway = await g.admitRun(request("/r", cookie), IP, uuid(12));
  assert.ok(!turnedAway.ok);
  if (!turnedAway.ok) {
    const b = await refused(turnedAway.response, 429, "busy");
    assert.equal(b.message, BUSY);
    assert.equal(b.retry_after_s, 20);
  }
  // a run that ends lets the first in line in
  const [first, ...others] = held;
  first.release();
  first.release(); // twice frees once
  const next = await waiting[0];
  assert.ok(next.ok);
  assert.equal(g.slots.busy, 6);
  for (const a of others) a.release();
  for (const w of waiting) {
    const a = await w;
    if (a.ok) a.release();
  }
  if (next.ok) next.release();
  assert.equal(g.slots.busy, 0);
});

test("a run that waits too long for a slot is turned away, and nothing is counted for it", async () => {
  const g = make({ slots: 1, queue: 1, queueWaitMs: 20, sessionRuns: 2 });
  const cookie = await signIn(g);
  const first = await g.admitRun(request("/r", cookie), IP, T1);
  assert.ok(first.ok);
  const late = await g.admitRun(request("/r", cookie), IP, T2);
  assert.ok(!late.ok);
  if (!late.ok) await refused(late.response, 429, "busy");
  if (first.ok) first.release();
  // the session had 2 questions: the first counted, the turned-away one did not
  assert.equal(await code(await runs(g, cookie, T2)), "ok");
  assert.equal(await code(await runs(g, cookie, uuid(3))), "session_limit");
});

test("a run that queued is checked again when it gets its slot: a limit another run used up while it waited still holds", async () => {
  const g = make({ slots: 1, queue: 2, queueWaitMs: 5_000, sessionRuns: 2 });
  const cookie = await signIn(g);
  const one = await g.admitRun(request("/r", cookie), IP, uuid(1)); // takes the slot; counts 1 of 2
  assert.ok(one.ok);
  const two = g.admitRun(request("/r", cookie), IP, uuid(2)); // queued: 1 of 2 used, so it passes the first look
  const three = g.admitRun(request("/r", cookie), IP, uuid(3)); // queued behind it, and passes the first look too
  assert.equal(g.slots.queued, 2);
  if (one.ok) one.release();
  const b = await two;
  assert.ok(b.ok);
  if (b.ok) b.release(); // that was the session's second question
  const c = await three;
  assert.ok(!c.ok, "the third finds the session's questions used");
  if (!c.ok) await refused(c.response, 429, "session_limit");
  assert.equal(g.slots.busy, 0, "and the slot it was given is free again");
});

test("a run that holds its slot too long is cut and the slot freed", async () => {
  const g = make({ slots: 1, holdMs: 30 });
  const cookie = await signIn(g);
  const a = await g.admitRun(request("/r", cookie), IP, T1);
  assert.ok(a.ok);
  if (!a.ok) return;
  assert.equal(a.signal.aborted, false);
  assert.equal(g.slots.busy, 1);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(a.signal.aborted, true);
  assert.equal(g.slots.busy, 0);
  a.release(); // after the cut, a no-op
  assert.equal(g.slots.busy, 0);
});

test("a stream holds its slot until it ends, however it ends", async () => {
  const chunks = (n: number) => new ReadableStream<Uint8Array>({ pull(c) { if (n-- > 0) c.enqueue(new Uint8Array([1])); else c.close(); } });
  const read = async (s: ReadableStream<Uint8Array>) => { let size = 0; for await (const c of s) size += c.length; return size; };

  let released = 0;
  assert.equal(await read(holdWhile(chunks(3), () => released++)), 3);
  assert.equal(released, 1, "read to its end");

  released = 0;
  const failing = new ReadableStream<Uint8Array>({ pull(c) { c.error(new Error("upstream reset")); } });
  await assert.rejects(read(holdWhile(failing, () => released++)), /upstream reset/);
  assert.equal(released, 1, "failed");

  released = 0;
  let cancelled = false;
  const endless = new ReadableStream<Uint8Array>({ pull(c) { c.enqueue(new Uint8Array([1])); }, cancel() { cancelled = true; } });
  const held = holdWhile(endless, () => released++);
  const reader = held.getReader();
  await reader.read();
  assert.equal(released, 0, "still streaming");
  await reader.cancel();
  assert.equal(released, 1, "the browser left");
  assert.equal(cancelled, true, "and the upstream stream was cancelled with it");
});

// ---- the contract between the limits -----------------------------------------------------------------------------------

/** Count the hits each counter takes, to see what a request counted. */
function spy(g: AskGuard) {
  const hits: Record<string, number> = {};
  for (const name of COUNTERS) {
    const counter = (g as unknown as Record<string, { hit: (...a: unknown[]) => void }>)[name];
    const hit = counter.hit.bind(counter);
    hits[name] = 0;
    counter.hit = (...a) => { hits[name]++; hit(...a); };
  }
  return hits;
}

test("a request that fails one limit counts against none of the others", async () => {
  const refusals: [string, Partial<AskLimits>][] = [
    ["session_limit", { sessionRuns: 1 }],
    ["thread_limit", { threadRuns: 1 }],
    ["address_burst", { addressBurst: 1 }],
    ["address_day", { addressDay: 1 }],
    ["global_day", { globalDay: 1 }],
    ["global_spend", { dailyUsd: 0.004 }],
  ];
  for (const [want, limits] of refusals) {
    const g = make(limits);
    const cookie = await signIn(g);
    const hits = spy(g);
    assert.equal(await code(await runs(g, cookie, T1)), "ok");
    assert.deepEqual(Object.values(hits), [1, 1, 1, 1, 1, 1], `${want}: a run that passes is counted once on every counter`);
    for (let i = 0; i < 5; i++) assert.equal(await code(await runs(g, cookie, T1)), want, want);
    assert.deepEqual(Object.values(hits), [1, 1, 1, 1, 1, 1], `${want}: five refusals counted nothing`);
  }
  // and the same through the slots: a run turned away for want of one counts nothing
  const g = make({ slots: 1, queue: 0 });
  const cookie = await signIn(g);
  const hits = spy(g);
  const held = await g.admitRun(request("/r", cookie), IP, T1);
  assert.ok(held.ok);
  assert.equal(await code(await runs(g, cookie, T2)), "busy");
  assert.deepEqual(Object.values(hits), [1, 1, 1, 1, 1, 1]);
  if (held.ok) held.release();
});

test("a conversation that is full does not use up the rest of what the visitor may ask", async () => {
  const g = make({ threadRuns: 2, sessionRuns: 20, addressBurst: 6 });
  const cookie = await signIn(g);
  for (let i = 0; i < 2; i++) assert.equal(await code(await runs(g, cookie, T1)), "ok");
  for (let i = 0; i < 9; i++) assert.equal(await code(await runs(g, cookie, T1)), "thread_limit");
  // 2 of the address's 6 and the session's 20 are used: 4 more questions, then the address's limit and not before
  const more = [];
  for (let i = 0; i < 5; i++) more.push(await code(await runs(g, cookie, uuid(i))));
  assert.deepEqual(more, ["ok", "ok", "ok", "ok", "address_burst"]);
});

test("the daily counters start over at 00:00 UTC; the sliding ones do not", async () => {
  const g = make({ addressDay: 2, addressBurst: 2 });
  now = Date.UTC(2026, 11, 8, 23, 59, 30);
  const cookie = await signIn(g);
  assert.equal(await code(await runs(g, cookie, uuid(1))), "ok");
  assert.equal(await code(await runs(g, cookie, uuid(2))), "ok");
  assert.equal(await code(await runs(g, cookie, uuid(3))), "address_burst", "the burst trips first: two in 10 minutes");
  now = Date.UTC(2026, 11, 9, 0, 0, 10);
  assert.equal(await code(await runs(g, cookie, uuid(4))), "address_burst", "00:00 UTC does not empty a window that slides");
  now += 10 * 60_000;
  assert.equal(await code(await runs(g, cookie, uuid(5))), "ok", "the daily count did start over: 2 a day allowed again");

  // and the ones that are daily: the address's, everyone's, the spend
  for (const [limit, want] of [[{ addressDay: 1 }, "address_day"], [{ globalDay: 1 }, "global_day"], [{ dailyUsd: 0.004 }, "global_spend"]] as const) {
    const day = make(limit);
    now = Date.UTC(2026, 11, 8, 23, 59, 0);
    const c = await signIn(day);
    assert.equal(await code(await runs(day, c, uuid(1))), "ok");
    const no = denied(await runs(day, c, uuid(2)));
    const b = await refused(no, 429, want);
    assert.equal(b.retry_after_s, 60, `${want}: 60 seconds to 00:00 UTC`);
    assert.equal(no.headers.get("retry-after"), "60");
    now = Date.UTC(2026, 11, 9, 0, 0, 0) - 1;
    assert.equal(await code(await runs(day, c, uuid(3))), want, `${want}: not before`);
    now = Date.UTC(2026, 11, 9, 0, 0, 0);
    assert.equal(await code(await runs(day, c, uuid(4))), "ok", `${want}: at 00:00 UTC`);
  }
});

test("a day counter: whole units a day, over at 00:00 UTC, one key's count not another's", () => {
  const c = new DayCounter(5);
  const noon = Date.UTC(2026, 11, 8, 12);
  assert.equal(c.peek("a", noon, 5), null);
  c.hit("a", noon, 3);
  assert.equal(c.peek("a", noon, 2), null);
  assert.equal(c.peek("a", noon, 3), 12 * 3600_000, "the wait is until 00:00 UTC");
  assert.equal(c.peek("b", noon, 5), null);
  assert.equal(c.peek("a", Date.UTC(2026, 11, 9), 5), null, "a new day");
});

test("threads, reads and cancels", async () => {
  // a new thread needs a session, and an address has 10 an hour
  const g = make("defaults");
  assert.equal(g.admitThread(request("/threads"), IP)?.status, 401);
  const cookie = await signIn(g);
  for (let i = 0; i < 10; i++) assert.equal(g.admitThread(request("/threads", cookie), IP), null, `thread ${i + 1}`);
  const b = await refused(g.admitThread(request("/threads", cookie), IP)!, 429, "thread_rate");
  assert.equal(b.retry_after_s, 3600);
  now += 3600_000;
  assert.equal(g.admitThread(request("/threads", await signIn(g)), IP), null);

  // a read needs no session, and an address has 60 in 10 minutes
  for (let i = 0; i < 60; i++) assert.equal(g.admitRead(IP), null, `read ${i + 1}`);
  await refused(g.admitRead(IP)!, 429, "read_rate");
  assert.equal(g.admitRead("198.51.100.7"), null);
  now += 10 * 60_000;
  assert.equal(g.admitRead(IP), null);

  // a cancel needs a session and is never counted, whatever has been used up
  const used = make({ sessionRuns: 1, threadRuns: 1, addressBurst: 1, addressDay: 1, globalDay: 1, dailyUsd: 0.004 });
  const c = await signIn(used);
  assert.equal(await code(await runs(used, c, T1)), "ok");
  assert.equal(await code(await runs(used, c, T1)), "session_limit");
  const hits = spy(used);
  assert.equal(used.admitCancel(request(`/threads/${T1}/runs/${T2}/cancel`), IP)?.status, 401);
  for (let i = 0; i < 100; i++) assert.equal(used.admitCancel(request(`/threads/${T1}/runs/${T2}/cancel`, c), IP), null);
  assert.deepEqual(Object.values(hits), [0, 0, 0, 0, 0, 0]);
});

test("a refusal is { code, message, retry_after_s } in the chat's voice, and every code is one the page knows", async () => {
  const seen = new Map<string, Response>();
  const take = async (limits: Partial<AskLimits>, trip: (g: AskGuard, cookie: string) => Promise<Response | null>) => {
    const g = make(limits);
    const res = await trip(g, await signIn(g));
    assert.ok(res);
    seen.set((await body(res.clone())).code, res);
  };
  const second = async (g: AskGuard, cookie: string) => { await runs(g, cookie, T1); const a = await runs(g, cookie, T1); return a.ok ? null : a.response; };
  await take({ sessionRuns: 1 }, second);
  await take({ threadRuns: 1 }, second);
  await take({ addressBurst: 1 }, second);
  await take({ addressDay: 1 }, second);
  await take({ globalDay: 1 }, second);
  await take({ dailyUsd: 0.004 }, second);
  await take({ slots: 1, queue: 0 }, async (g, cookie) => { await g.admitRun(request("/r", cookie), IP, T1); const a = await g.admitRun(request("/r", cookie), IP, T2); return a.ok ? null : a.response; });
  await take({ addressThreads: 1 }, async (g, cookie) => { g.admitThread(request("/threads", cookie), IP); return g.admitThread(request("/threads", cookie), IP); });
  await take({ addressReads: 1 }, async (g) => { g.admitRead(IP); return g.admitRead(IP); });
  await take({ addressSessions: 1 }, async (g) => g.startSession(sessionRequest(), IP));
  assert.deepEqual([...seen.keys()].sort(), ["address_burst", "address_day", "busy", "global_day", "global_spend", "read_rate", "session_limit", "session_rate", "thread_limit", "thread_rate"]);
  for (const [name, res] of seen) {
    assert.equal(res.status, 429, name);
    assert.ok(name in REFUSALS, `${name} is a code the page knows`);
    const b = await body(res);
    assert.deepEqual(Object.keys(b).sort(), ["code", "message", "retry_after_s"]);
    assert.ok(b.message.length > 10 && b.message.length < 200 && !b.message.includes("!"), `${name}: ${b.message}`);
    assert.equal(res.headers.get("retry-after"), b.retry_after_s === null ? null : String(b.retry_after_s), name);
    assert.equal(res.headers.get("cache-control"), "no-store");
  }
  // the allowances that end for the day or the visit offer a way to reach Leo; a full conversation offers a new one; a pause only says so
  assert.deepEqual(
    ["session_limit", "address_day", "global_day", "global_spend", "thread_limit", "address_burst", "busy"].map((c) => REFUSALS[c]),
    ["email", "email", "email", "email", "fresh", null, null],
  );
});
