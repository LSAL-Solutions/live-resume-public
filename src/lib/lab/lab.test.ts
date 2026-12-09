import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { DEFAULTS, Lab, type LabConfig } from "./lab.ts";
import { AgentServerStore, type SpendRow } from "./spend.ts";
import { readSse } from "./sse.ts";

// The Lab against a fake agent server that replays the two real streams in fixtures/ (and keeps a store), and a stub
// for Cloudflare's siteverify. Nothing leaves this process.
type Capture = { events: { event: string; data: string }[] };
const fixture = (name: string): Capture => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));
const STREAMS: Record<string, Capture> = { "resume-ask-eval-haiku": fixture("haiku-sandbox"), "resume-ask-eval-super": fixture("super-sandbox") };

type Seen = { method: string; url: string; headers: IncomingMessage["headers"]; body: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
const upstream = { server: null as Server | null, url: "", seen: [] as Seen[], hang: new Set<string>(), stall: new Set<string>(), rows: new Map<string, SpendRow>(), failStore: false, nextThread: 0 };

async function bodyOf(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const text = Buffer.concat(chunks).toString("utf8");
  try { return text ? JSON.parse(text) : null; } catch { return text; }
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const body = await bodyOf(req);
  upstream.seen.push({ method: req.method!, url: req.url!, headers: req.headers, body });
  const url = req.url!;
  const send = (status: number, payload?: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(payload === undefined ? undefined : JSON.stringify(payload)); };
  if (req.method === "POST" && url === "/threads") return send(200, { thread_id: `00000000-0000-4000-8000-${String(++upstream.nextThread).padStart(12, "0")}` });
  if (url.startsWith("/store/items")) {
    if (upstream.failStore) return send(500, { code: "down" });
    if (url === "/store/items/search") {
      const prefix = (body.namespace_prefix as string[]).join("/");
      return send(200, { items: [...upstream.rows].filter(([k]) => k.startsWith(prefix + "/")).map(([k, value]) => ({ namespace: prefix.split("/"), key: k.slice(prefix.length + 1), value })) });
    }
    if (req.method === "PUT") { upstream.rows.set(`${body.namespace.join("/")}/${body.key}`, body.value); return send(204); }
  }
  const run = /^\/threads\/([^/]+)\/runs\/stream$/.exec(url);
  if (req.method === "POST" && run) {
    const events = STREAMS[body.assistant_id]?.events;
    if (!events) return send(404, { code: "agent_not_found" });
    res.writeHead(200, { "content-type": "text/event-stream" });
    const hang = upstream.hang.has(body.assistant_id);
    for (const [i, e] of events.entries()) {
      if (res.destroyed) return;
      res.write(`event: ${e.event}\ndata: ${e.data}\n\n`);
      if (upstream.stall.has(body.assistant_id) && i === 0) return void res.on("close", () => {}); // accepted, then queued: no values event
      if (hang && i === 1) return void res.on("close", () => {}); // starts, then never ends
      await new Promise((r) => setImmediate(r));
    }
    return void res.end();
  }
  if (/\/cancel$/.test(url)) return send(202);
  send(404, { code: "not_found" });
}

before(async () => {
  upstream.server = createServer((req, res) => void handle(req, res));
  await new Promise<void>((r) => upstream.server!.listen(0, "127.0.0.1", r));
  upstream.url = `http://127.0.0.1:${(upstream.server!.address() as AddressInfo).port}`;
});
after(() => { upstream.server?.closeAllConnections(); upstream.server?.close(); });

const KEY = "platform-key-for-tests";
const IP = "203.0.113.9";
const HOST = "lcoleman.myliveresi.com";
let turnstile = { success: true, action: "lab", hostname: HOST } as Record<string, unknown>;
const verifies: URLSearchParams[] = [];

function makeLab(over: Partial<LabConfig> = {}, now = () => Date.now()) {
  const server = { url: upstream.url, key: KEY, tenant: "resume-visitors" };
  const cfg: LabConfig = {
    server, turnstile: { siteKey: "site-key", secret: "turnstile-secret" }, allowedHosts: [HOST], prometheusUrl: null,
    haikuDailyUsd: DEFAULTS.haikuDailyUsd, reserveUsd: DEFAULTS.reserveUsd, floorUsd: DEFAULTS.floorUsd,
    limits: { ...DEFAULTS.limits }, timeoutMs: { ...DEFAULTS.timeoutMs }, startMs: { ...DEFAULTS.startMs }, slots: { haiku: { ...DEFAULTS.slots.haiku }, super: { ...DEFAULTS.slots.super } },
    queueWaitMs: 60, rate: { ...DEFAULTS.rate }, sessionTtlS: DEFAULTS.sessionTtlS, ...over,
  };
  const fetcher: typeof fetch = async (input, init) => {
    if (String(input).startsWith("https://challenges.cloudflare.com/")) {
      verifies.push(init!.body as URLSearchParams);
      if (turnstile === null) throw new Error("unreachable");
      return Response.json(turnstile);
    }
    return fetch(input, init);
  };
  return new Lab(cfg, { fetch: fetcher, now, store: new AgentServerStore(fetcher, cfg.server), log: () => {} });
}

const reset = () => { upstream.seen = []; upstream.hang.clear(); upstream.stall.clear(); upstream.rows.clear(); upstream.failStore = false; turnstile = { success: true, action: "lab", hostname: HOST }; verifies.length = 0; };
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`https://${HOST}${path}`, { method: "POST", headers: { host: HOST, "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });

async function session(lab: Lab, ip = IP) {
  const res = await lab.startSession(post("/api/lab/session", { "cf-turnstile-response": "token" }), ip);
  assert.equal(res.status, 200, await res.clone().text());
  return res.headers.get("set-cookie")!.split(";")[0];
}
const runOf = (lab: Lab, cookie: string, question = "How much memory does one sandbox get?", extra: Record<string, unknown> = {}, ip = IP) =>
  lab.run(post("/api/lab/run", { question, ...extra }, { cookie }), ip);

async function events(res: Response) {
  const out: { event: string; data: any }[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  for await (const e of readSse(res.body!)) out.push({ event: e.event, data: JSON.parse(e.data) });
  return out;
}
const runsAsked = () => upstream.seen.filter((s) => /\/runs\/stream$/.test(s.url));

test("a Turnstile pass buys a session cookie; every failure of the check is refused", async () => {
  reset();
  const lab = makeLab();
  const res = await lab.startSession(post("/api/lab/session", { "cf-turnstile-response": "tok" }), IP);
  assert.equal(res.status, 200);
  const cookie = res.headers.get("set-cookie")!;
  assert.match(cookie, /^lab_session=[\w-]+\.[\w-]+; Path=\/api\/lab; Max-Age=1800; HttpOnly; SameSite=Strict; Secure$/);
  assert.ok(!cookie.includes(IP), "the cookie never holds the address");
  assert.equal(verifies[0].get("secret"), "turnstile-secret", "verified server-side with the secret");
  assert.equal(verifies[0].get("response"), "tok");

  for (const bad of [{ success: false }, { success: true, action: "other", hostname: HOST }, { success: true, action: "lab", hostname: "evil.example" }, { success: true, action: "lab" }]) {
    turnstile = bad;
    const r = await lab.startSession(post("/api/lab/session", { "cf-turnstile-response": "tok" }), "198.51.100.1");
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.equal((await r.json()).code, "bot_check");
  }
  turnstile = null as never; // Cloudflare can't be reached: fails closed
  assert.equal((await lab.startSession(post("/api/lab/session", { "cf-turnstile-response": "tok" }), "198.51.100.2")).status, 400);
  assert.equal((await lab.startSession(post("/api/lab/session", {}), "198.51.100.3")).status, 400, "no token");
});

test("sessions: only same-origin, JSON of at most 4 KB, six starts per address in ten minutes", async () => {
  reset();
  const lab = makeLab();
  assert.equal((await lab.startSession(post("/api/lab/session", { token: "t" }, { origin: "https://evil.example" }), IP)).status, 403);
  assert.equal((await lab.startSession(post("/api/lab/session", { token: "t" }, { "sec-fetch-site": "cross-site" }), IP)).status, 403);
  assert.equal((await lab.startSession(post("/api/lab/session", "x".repeat(5000)), IP)).status, 413);
  assert.equal((await lab.startSession(post("/api/lab/session", "{not json"), IP)).status, 400);
  const ok = await lab.startSession(post("/api/lab/session", { token: "t" }, { origin: `https://${HOST}`, "sec-fetch-site": "same-origin" }), "198.51.100.50");
  assert.equal(ok.status, 200);
  for (let i = 0; i < 6; i++) assert.equal((await lab.startSession(post("/api/lab/session", { token: "t" }), "198.51.100.60")).status, 200);
  const limited = await lab.startSession(post("/api/lab/session", { token: "t" }), "198.51.100.60");
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("retry-after")) > 0);
});

test("no CORS: a cross-origin request gets no reply a page could read, and nothing sends an allow-origin header", async () => {
  reset();
  const lab = makeLab();
  const res = await lab.run(post("/api/lab/run", { question: "q" }, { origin: "https://evil.example" }), IP);
  assert.equal(res.status, 403);
  for (const r of [res, await lab.status(new Request(`https://${HOST}/api/lab`), IP), await lab.startSession(post("/api/lab/session", { token: "t" }), IP)]) {
    assert.equal(r.headers.get("access-control-allow-origin"), null);
  }
});

test("a run without a valid session is refused before anything upstream is called", async () => {
  reset();
  const lab = makeLab();
  assert.equal((await lab.run(post("/api/lab/run", { question: "How much memory does one sandbox get?" }), IP)).status, 401);
  const cookie = await session(lab);
  assert.equal((await runOf(lab, cookie, undefined, {}, "198.51.100.77")).status, 401, "a session belongs to the address it was issued to");
  assert.equal((await runOf(lab, cookie.slice(0, -3) + "AAA")).status, 401, "a tampered cookie");
  assert.equal(upstream.seen.length, 0);
});

test("a question: at most 500 characters, a JSON body of at most 4 KB, and not empty", async () => {
  reset();
  const lab = makeLab();
  const cookie = await session(lab);
  assert.equal((await runOf(lab, cookie, "x".repeat(501))).status, 400);
  assert.equal((await runOf(lab, cookie, "   ")).status, 400);
  assert.equal((await lab.run(post("/api/lab/run", "x".repeat(5000), { cookie }), IP)).status, 413);
  assert.equal((await lab.run(post("/api/lab/run", { question: 7 }, { cookie }), IP)).status, 400);
  assert.equal(runsAsked().length, 0);
  const ok = await runOf(lab, cookie, "y".repeat(500));
  assert.equal(ok.status, 200);
  await events(ok);
});

test("a pair runs only the two arms, whatever the visitor sends, and counts Haiku's dollars", async () => {
  reset();
  const lab = makeLab();
  const cookie = await session(lab);
  const res = await runOf(lab, cookie, "How much memory does one sandbox get?", { assistant_id: "resume-ask", agent: "estate-ops", arm: "rerank", config: { recursion_limit: 99999 } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type")!, /^text\/event-stream/);
  assert.equal(res.headers.get("access-control-allow-origin"), null);
  const all = await events(res);

  const plan = all.find((e) => e.event === "plan")!.data;
  assert.deepEqual(plan.arms, { haiku: "live", super: "live" });
  assert.deepEqual(plan.notices, []);
  const done = Object.fromEntries(all.filter((e) => e.event === "done").map((e) => [e.data.arm, e.data.summary]));
  assert.equal(done.haiku.status, "success");
  assert.equal(done.super.status, "success");
  assert.match(done.haiku.answer, /^Each sandbox gets 1 GiB/);
  assert.match(done.super.answer, /^One sandbox gets 1 GiB/);
  assert.equal(done.haiku.cost_usd, 0.00226);
  assert.equal(done.super.cost_usd, null);
  for (const arm of ["haiku", "super"]) {
    assert.ok(all.some((e) => e.event === "token" && e.data.arm === arm), `${arm} streams tokens`);
    assert.ok(all.some((e) => e.event === "retrieved" && e.data.arm === arm), `${arm} sends its passages`);
    assert.ok(all.some((e) => e.event === "start" && e.data.arm === arm));
  }
  assert.equal(all.at(-1)!.event, "end");

  // what the agent server was asked: exactly the two arms, as the platform, for a hashed visitor, with the Lab's caps
  const asked = runsAsked();
  assert.deepEqual(asked.map((s) => s.body.assistant_id).sort(), ["resume-ask-eval-haiku", "resume-ask-eval-super"]);
  for (const s of asked) {
    assert.equal(s.headers.authorization, `Bearer ${KEY}`);
    assert.match(String(s.headers["x-visitor-id"]), /^[0-9a-f]{16}$/);
    assert.ok(!String(s.headers["x-visitor-id"]).includes("203"));
    assert.equal(s.body.multitask_strategy, "reject");
    assert.deepEqual(s.body.input.messages, [{ type: "human", content: "How much memory does one sandbox get?\n\n(The visitor is looking at the site plan.)" }]);
    assert.equal(s.body.config.recursion_limit, 80, "the visitor's config never goes through");
    assert.ok(s.body.config.tags.includes("lab"));
    assert.deepEqual(Object.keys(s.body).sort(), ["assistant_id", "config", "input", "multitask_strategy", "stream_mode"]);
  }

  // the day's spend is counted and persisted (one row per site process)
  assert.equal(lab.ledger!.spentUsd, 0.00226);
  const row = [...upstream.rows.entries()].find(([k]) => k.includes("/site-lab/spend/"))!;
  assert.equal(row[1].spent_usd, 0.00226);
  assert.equal(row[1].haiku_runs, 1);
  assert.equal(row[1].pairs, 1);
});

test("at the day's cap, new runs go to Super alone, with the note about Super's latency", async () => {
  reset();
  const day = new Date().toISOString().slice(0, 10);
  upstream.rows.set(`resume-visitors/site-lab/spend/${day}/another-pod`, { spent_usd: 19.99, haiku_runs: 9000, super_runs: 0, pairs: 10, updated_at: "" });
  const lab = makeLab();
  const cookie = await session(lab);
  const status = await (await lab.status(new Request(`https://${HOST}/api/lab`, { headers: { cookie } }), IP)).json();
  assert.equal(status.haiku.state, "capped");
  assert.equal(status.haiku.spent_usd, 19.99);
  const all = await events(await runOf(lab, cookie));
  const plan = all.find((e) => e.event === "plan")!.data;
  assert.equal(plan.arms.haiku, "capped");
  assert.match(plan.notices[0].message, /used up, so this question runs on Super alone/);
  assert.match(plan.notices[0].message, /median is about 65 seconds/);
  assert.deepEqual(runsAsked().map((s) => s.body.assistant_id), ["resume-ask-eval-super"]);
  assert.equal(all.filter((e) => e.event === "done").length, 1);
});

test("when the spend counter can't be read, Haiku is off and Super still runs", async () => {
  reset();
  upstream.failStore = true;
  const lab = makeLab();
  const cookie = await session(lab);
  const all = await events(await runOf(lab, cookie));
  assert.equal(all.find((e) => e.event === "plan")!.data.arms.haiku, "unavailable");
  assert.deepEqual(runsAsked().map((s) => s.body.assistant_id), ["resume-ask-eval-super"]);
});

test("limits: a burst per address, a budget per session, a burst for everyone, a day for everyone", async () => {
  reset();
  const lab = makeLab({ rate: { ...DEFAULTS.rate, ipBurst: 2, sessionPairs: 5 } });
  const cookie = await session(lab);
  for (let i = 0; i < 2; i++) await events(await runOf(lab, cookie));
  const third = await runOf(lab, cookie);
  assert.equal(third.status, 429);
  const body = await third.json();
  assert.equal(body.scope, "ip_burst");
  assert.ok(Number(third.headers.get("retry-after")) > 0);
  assert.equal(runsAsked().length, 4, "a refused run called nothing upstream");

  reset();
  const bySession = makeLab({ rate: { ...DEFAULTS.rate, sessionPairs: 1 } });
  const c = await session(bySession);
  await events(await runOf(bySession, c));
  const second = await runOf(bySession, c);
  assert.equal(second.status, 429);
  assert.equal((await second.json()).scope, "session");

  reset();
  const globalBurst = makeLab({ rate: { ...DEFAULTS.rate, globalBurst: 1 } });
  await events(await runOf(globalBurst, await session(globalBurst, "198.51.100.1"), undefined, {}, "198.51.100.1"));
  const other = await runOf(globalBurst, await session(globalBurst, "198.51.100.2"), undefined, {}, "198.51.100.2");
  assert.equal((await other.json()).scope, "global_burst");

  reset();
  const globalDay = makeLab({ rate: { ...DEFAULTS.rate, globalDay: 1 } });
  await events(await runOf(globalDay, await session(globalDay, "198.51.100.3"), undefined, {}, "198.51.100.3"));
  const next = await runOf(globalDay, await session(globalDay, "198.51.100.4"), undefined, {}, "198.51.100.4");
  assert.equal(next.status, 429);
  assert.equal((await next.json()).scope, "global_day");
});

test("when Super's slots are full the pair waits, then Super falls back to a recorded run; Haiku still answers", async () => {
  reset();
  const lab = makeLab({ slots: { haiku: { max: 6, queue: 0 }, super: { max: 1, queue: 1 } } });
  const cookie = await session(lab);
  upstream.hang.add("resume-ask-eval-super");
  const first = runOf(lab, cookie); // takes Super's one slot and never finishes
  await new Promise((r) => setTimeout(r, 100));
  upstream.hang.clear();
  const second = await events(await runOf(lab, cookie));
  const fallback = second.find((e) => e.event === "fallback")!;
  assert.equal(fallback.data.arm, "super");
  assert.equal(fallback.data.reason, "busy");
  assert.ok(second.some((e) => e.event === "queued" && e.data.arm === "super"));
  assert.ok(second.some((e) => e.event === "done" && e.data.arm === "haiku" && e.data.summary.status === "success"));
  assert.ok(!second.some((e) => e.event === "done" && e.data.arm === "super"));
  const res = await first;
  await res.body!.cancel();
  await new Promise((r) => setTimeout(r, 300)); // the first pair's cancel to the agent server lands before the next test
});

test("a browser that leaves cancels the runs upstream and Haiku is charged the floor, not nothing", async () => {
  reset();
  const lab = makeLab();
  const cookie = await session(lab);
  upstream.hang.add("resume-ask-eval-haiku");
  upstream.hang.add("resume-ask-eval-super");
  const gone = new AbortController();
  const res = await lab.run(new Request(`https://${HOST}/api/lab/run`, { method: "POST", headers: { host: HOST, "content-type": "application/json", cookie }, body: JSON.stringify({ question: "q" }), signal: gone.signal }), IP);
  const reader = res.body!.getReader();
  await reader.read(); // the plan
  await new Promise((r) => setTimeout(r, 150));
  gone.abort();
  await new Promise((r) => setTimeout(r, 300));
  const cancels = upstream.seen.filter((s) => /\/cancel$/.test(s.url));
  assert.equal(cancels.length, 2, "both runs are cancelled on the server");
  assert.equal(lab.ledger!.spentUsd, 0.002, "the cut-off Haiku run counts the floor");
  assert.equal(lab.slots.super.busy, 0);
  assert.equal(lab.slots.haiku.busy, 0);
});

test("a run past a cap is stopped and cancelled, and what it cost is counted", async () => {
  reset();
  const lab = makeLab({ limits: { ...DEFAULTS.limits, maxOutputTokens: 100 } });
  const cookie = await session(lab);
  const all = await events(await runOf(lab, cookie));
  const done = Object.fromEntries(all.filter((e) => e.event === "done").map((e) => [e.data.arm, e.data.summary]));
  assert.equal(done.haiku.status, "limit");
  assert.equal(done.haiku.limit, "output_tokens");
  assert.match(done.haiku.error, /more than 100 output tokens/);
  assert.ok(lab.ledger!.spentUsd > 0);
  assert.ok(upstream.seen.some((s) => /\/cancel$/.test(s.url)));
});

test("a run that outlasts its wall-clock limit is stopped", async () => {
  reset();
  const lab = makeLab({ timeoutMs: { haiku: 150, super: 150 } });
  const cookie = await session(lab);
  upstream.hang.add("resume-ask-eval-super");
  const all = await events(await runOf(lab, cookie));
  const done = all.filter((e) => e.event === "done").map((e) => e.data.summary);
  const superRun = done.find((s) => s.arm === "super");
  assert.equal(superRun.status, "timeout");
  assert.equal(superRun.limit, "time");
  assert.match(superRun.error, /Stopped after 0 seconds|Stopped after \d+ seconds/);
  assert.equal(done.find((s) => s.arm === "haiku").status, "success");
});

test("an upstream that fails is reported per arm, without its address or its error text", async () => {
  reset();
  const lab = makeLab({ server: { url: "http://127.0.0.1:9", key: KEY, tenant: "resume-visitors" } });
  const cookie = await session(lab);
  const all = await events(await runOf(lab, cookie));
  const plan = all.find((e) => e.event === "plan")!.data;
  assert.equal(plan.arms.haiku, "unavailable", "no counter to read: Haiku off");
  const superRun = all.find((e) => e.event === "done" && e.data.arm === "super")!.data.summary;
  assert.equal(superRun.status, "error");
  assert.equal(superRun.error, "the agent server can't be reached right now");
  assert.ok(!JSON.stringify(all).includes("127.0.0.1"));
});

test("without Turnstile or an agent server, live runs are off", async () => {
  reset();
  const off = makeLab({ turnstile: null });
  assert.equal(off.live, false);
  assert.equal((await off.run(post("/api/lab/run", { question: "q" }), IP)).status, 503);
  assert.equal((await off.startSession(post("/api/lab/session", { token: "t" }), IP)).status, 503);
  const status = await (await off.status(new Request(`https://${HOST}/api/lab`), IP)).json();
  assert.equal(status.live, false);
  assert.equal(status.turnstile, null);
});

test("sparks: the fixed list only, one fetch for everyone for 15 seconds", async () => {
  reset();
  const queries: string[] = [];
  const prom = createServer((req, res) => {
    const u = new URL(req.url!, "http://x");
    queries.push(u.pathname + " " + (u.searchParams.get("query") ?? ""));
    res.writeHead(200, { "content-type": "application/json" });
    const range = u.pathname.endsWith("query_range");
    res.end(JSON.stringify({ status: "success", data: { result: [range ? { values: [[1, "1"], [2, "3"]] } : { value: [1, "4"] }] } }));
  });
  await new Promise<void>((r) => prom.listen(0, "127.0.0.1", r));
  try {
    const url = `http://127.0.0.1:${(prom.address() as AddressInfo).port}/prom`;
    let now = 1_000_000;
    const lab = makeLab({ prometheusUrl: url }, () => now);
    const first = await (await lab.sparksReport(new Request(`https://${HOST}/api/lab/sparks?query=up`), IP)).json();
    assert.equal(first.tiles.length, 12);
    assert.deepEqual(first.tiles.find((t: any) => t.id === "running"), { id: "running", label: "Requests running", unit: "", note: "right now", value: 4, series: [1, 3] }); // eslint-disable-line @typescript-eslint/no-explicit-any
    const n = queries.length;
    assert.ok(queries.every((q) => /vllm:|node_memory/.test(q)), "only the list's own expressions reach Prometheus; the request's ?query=up did not");
    await lab.sparksReport(new Request(`https://${HOST}/api/lab/sparks`), "198.51.100.5");
    assert.equal(queries.length, n, "served from the 15-second cache");
    now += 16_000;
    await lab.sparksReport(new Request(`https://${HOST}/api/lab/sparks`), "198.51.100.5");
    assert.ok(queries.length > n);
    assert.equal((await makeLab({ prometheusUrl: null }).sparksReport(new Request(`https://${HOST}/api/lab/sparks`), IP)).status, 503);
  } finally {
    prom.closeAllConnections();
    prom.close();
  }
});

test("a run the agent server keeps queued past its start deadline is let go, and its slot is freed", async () => {
  reset();
  const lab = makeLab({ startMs: { haiku: 5_000, super: 120 } });
  const cookie = await session(lab);
  upstream.stall.add("resume-ask-eval-super");
  const all = await events(await runOf(lab, cookie));
  const superRun = all.find((e) => e.event === "done" && e.data.arm === "super")!.data.summary;
  assert.equal(superRun.status, "timeout");
  assert.equal(superRun.limit, "queue");
  assert.match(superRun.error, /didn't start this run within 0 seconds|didn't start this run within \d+ seconds/);
  assert.equal(all.find((e) => e.event === "done" && e.data.arm === "haiku")!.data.summary.status, "success");
  assert.equal(lab.slots.super.busy, 0);
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(upstream.seen.some((s) => /\/cancel$/.test(s.url)), "and cancelled on the agent server");
});
