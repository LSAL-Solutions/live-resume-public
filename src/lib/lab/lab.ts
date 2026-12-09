// The Lab's server: two arms of the same agent, side by side, in front of the public. Pure of Astro (the routes in
// pages/api/lab/ only read the config and hand over a Request), so its tests drive it with a fake agent server.
//
//   status    GET  /api/lab            what is on, the budget, this visitor's session
//   session   POST /api/lab/session    a Cloudflare Turnstile token, checked server-side, buys a short session cookie
//   run       POST /api/lab/run        one question on both arms: an SSE stream of the two runs, side by side
//   sparks    GET  /api/lab/sparks     Super's serving numbers from Prometheus (a fixed list of queries)
//
// What keeps a public page that spends money and holds a GPU from being used against its owner:
//   - a Turnstile pass on every session start, verified with Cloudflare (action and hostname checked), and a signed,
//     short-lived, visitor-bound session cookie checked on every run (guards.ts);
//   - the agent is never the visitor's choice: the body names only a question, and the server picks the two arms
//     (resume-ask-eval-haiku and resume-ask-eval-super) and nothing else;
//   - limits per address (a burst and a day), per session and for everyone (a burst and a day), counted before any upstream call;
//   - a request body of at most 4 KB, a question of at most 500 characters, no CORS (a request from another origin is refused);
//   - Haiku's spend is counted from the stream's usage and capped per UTC day (spend.ts); past the cap, Super alone;
//   - slots per arm with a short queue (guards.ts), caps on steps, tool calls, output tokens and the prompt (collector.ts),
//     a wall-clock limit per run, and the upstream run cancelled when the browser leaves or a cap is hit.
import { randomBytes } from "node:crypto";
import { AGENTS, RunCollector, type Arm, type Emit, type Limits, type RunStatus } from "./collector.ts";
import { MESSAGES, NOTICES } from "./copy.ts";
import { SlidingCounter, Slots, cookieValue, readJsonBody, signSession, verifySession, visitorHash } from "./guards.ts";
import { SpendLedger, type SpendStore } from "./spend.ts";
import { readSse, sseFrame } from "./sse.ts";
import { fetchSparks, type SparksReport } from "./sparks.ts";
import { verifyTurnstile } from "../turnstile.ts";

export const COOKIE = "lab_session";
export const MAX_CHARS = 500;
const MAX_BODY = 4096;
const TEN_MIN = 10 * 60_000;
const DAY = 24 * 3600_000;

export type LabConfig = {
  server: { url: string; key: string; tenant: string };
  /** Cloudflare Turnstile; live runs are off without it (the recorded runs need nothing). */
  turnstile: { siteKey: string; secret: string; verifyUrl?: string } | null;
  /** The hostnames Cloudflare may say a Turnstile token was solved on. */
  allowedHosts: string[];
  prometheusUrl: string | null;
  haikuDailyUsd: number;
  /** Held for a Haiku run while it runs; about ten median runs. */
  reserveUsd: number;
  /** What a Haiku run cut off before any usage arrived counts for. */
  floorUsd: number;
  limits: Limits;
  timeoutMs: Record<Arm, number>;
  /** How long a run may wait for the agent server to start it (it queues a run until its model has room) before the Lab stops it. */
  startMs: Record<Arm, number>;
  slots: Record<Arm, { max: number; queue: number }>;
  queueWaitMs: number;
  rate: { ipBurst: number; ipDay: number; sessionPairs: number; globalBurst: number; globalDay: number; sessionStartsPerIp: number; sessionStartsGlobal: number };
  sessionTtlS: number;
};

export const DEFAULTS = {
  haikuDailyUsd: 20,
  reserveUsd: 0.02,
  floorUsd: 0.002,
  limits: { maxModelCalls: 8, maxToolCalls: 12, maxOutputTokens: 6_000, maxInputTokens: 100_000 },
  timeoutMs: { haiku: 60_000, super: 200_000 },
  startMs: { haiku: 20_000, super: 60_000 },
  slots: { haiku: { max: 6, queue: 0 }, super: { max: 2, queue: 3 } },
  queueWaitMs: 25_000,
  rate: { ipBurst: 3, ipDay: 10, sessionPairs: 5, globalBurst: 30, globalDay: 300, sessionStartsPerIp: 6, sessionStartsGlobal: 120 },
  sessionTtlS: 30 * 60,
} as const;

export type LabEnv = { fetch: typeof fetch; now: () => number; store?: SpendStore; log?: (message: string) => void };

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
const refuse = (status: number, code: string, message: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  json({ code, message, ...extra }, status, headers);

export class Lab {
  readonly cfg: LabConfig;
  private readonly env: LabEnv;
  readonly ledger: SpendLedger | null;
  readonly slots: Record<Arm, Slots>;
  private readonly ipBurst: SlidingCounter;
  private readonly ipDay: SlidingCounter;
  private readonly globalBurst: SlidingCounter;
  private readonly sessionStartsIp: SlidingCounter;
  private readonly sessionStartsAll: SlidingCounter;
  private readonly readsIp: SlidingCounter;
  private readonly sessionPairs = new Map<string, number>();
  private sparks: { at: number; report: SparksReport } | null = null;
  private sparksInFlight: Promise<SparksReport> | null = null;

  constructor(cfg: LabConfig, env: LabEnv) {
    this.cfg = cfg;
    this.env = env;
    this.ledger = env.store
      ? new SpendLedger(env.store, { instance: randomBytes(6).toString("hex"), limitUsd: cfg.haikuDailyUsd, reserveUsd: cfg.reserveUsd, floorUsd: cfg.floorUsd, now: env.now, log: env.log })
      : null;
    this.slots = { haiku: new Slots(cfg.slots.haiku.max, cfg.slots.haiku.queue), super: new Slots(cfg.slots.super.max, cfg.slots.super.queue) };
    this.ipBurst = new SlidingCounter(cfg.rate.ipBurst, TEN_MIN);
    this.ipDay = new SlidingCounter(cfg.rate.ipDay, DAY);
    this.globalBurst = new SlidingCounter(cfg.rate.globalBurst, TEN_MIN);
    this.sessionStartsIp = new SlidingCounter(cfg.rate.sessionStartsPerIp, TEN_MIN);
    this.sessionStartsAll = new SlidingCounter(cfg.rate.sessionStartsGlobal, TEN_MIN);
    this.readsIp = new SlidingCounter(60, 60_000);
  }

  /** Live runs need the agent server, the spend counter's store and the bot check; without any, only the recorded runs work. */
  get live(): boolean {
    return !!this.cfg.turnstile && !!this.ledger;
  }

  // ---- shared checks -------------------------------------------------------------------------------------------

  /** A same-origin request only: what a browser sends from this page. No CORS headers are ever sent, so nothing else gets a reply it can read. */
  private sameOrigin(request: Request): boolean {
    const site = request.headers.get("sec-fetch-site");
    if (site && site !== "same-origin" && site !== "none") return false;
    const origin = request.headers.get("origin");
    if (!origin) return true;
    try {
      return new URL(origin).host === (request.headers.get("host") ?? new URL(request.url).host);
    } catch {
      return false;
    }
  }

  private async body(request: Request): Promise<{ ok: true; value: Record<string, unknown> } | { ok: false; response: Response }> {
    const read = await readJsonBody(request, MAX_BODY);
    if (read.ok) return read;
    return { ok: false, response: read.reason === "too_large" ? refuse(413, "too_large", MESSAGES.too_large) : refuse(400, "bad_request", MESSAGES.bad_request) };
  }

  private session(request: Request, visitor: string) {
    const token = cookieValue(request.headers.get("cookie"), COOKIE);
    return verifySession(this.cfg.server.key, token, this.visitorId(visitor), Math.floor(this.env.now() / 1000));
  }

  private visitorId(ip: string) {
    return visitorHash(this.cfg.server.key, ip);
  }

  // ---- status --------------------------------------------------------------------------------------------------

  async status(request: Request, ip: string): Promise<Response> {
    const now = this.env.now();
    if (this.readsIp.peek(ip, now) !== null) return refuse(429, "rate_limited", MESSAGES.rate_ip);
    this.readsIp.hit(ip, now);
    const session = this.live ? this.session(request, ip) : null;
    const haiku = this.ledger ? await this.ledger.haiku() : "unavailable";
    const spend = this.ledger?.snapshot();
    return json({
      live: this.live,
      turnstile: this.cfg.turnstile ? { site_key: this.cfg.turnstile.siteKey } : null,
      max_chars: MAX_CHARS,
      haiku: {
        state: haiku, spent_usd: spend && spend.counter_ok ? Math.round(spend.spent_usd * 100) / 100 : null, daily_usd: this.cfg.haikuDailyUsd,
        notice: haiku === "capped" ? NOTICES.haiku_capped : haiku === "unavailable" ? NOTICES.haiku_unavailable : null,
      },
      super: { slots: this.cfg.slots.super.max, busy: this.slots.super.busy, queued: this.slots.super.queued },
      session: session ? { expires_at: session.exp, pairs_left: Math.max(0, this.cfg.rate.sessionPairs - (this.sessionPairs.get(session.sid) ?? 0)) } : null,
    });
  }

  // ---- session -------------------------------------------------------------------------------------------------

  async startSession(request: Request, ip: string): Promise<Response> {
    if (!this.sameOrigin(request)) return refuse(403, "forbidden", MESSAGES.forbidden);
    const turnstile = this.cfg.turnstile;
    if (!this.live || !turnstile) return refuse(503, "not_configured", MESSAGES.not_configured);
    const now = this.env.now();
    const wait = this.sessionStartsIp.peek(ip, now) ?? this.sessionStartsAll.peek("all", now);
    if (wait !== null) return refuse(429, "rate_limited", MESSAGES.rate_ip, { scope: "session_start", retry_after_s: Math.ceil(wait / 1000) }, { "retry-after": String(Math.ceil(wait / 1000)) });
    this.sessionStartsIp.hit(ip, now);
    this.sessionStartsAll.hit("all", now);

    const parsed = await this.body(request);
    if (!parsed.ok) return parsed.response;
    const token = parsed.value["cf-turnstile-response"] ?? parsed.value.token;
    if (!(await this.verifyTurnstile(turnstile.secret, token, ip))) return refuse(400, "bot_check", MESSAGES.bot_check);

    const nowS = Math.floor(now / 1000);
    const exp = nowS + this.cfg.sessionTtlS;
    const sid = randomBytes(12).toString("hex");
    const cookie = signSession(this.cfg.server.key, { sid, vis: this.visitorId(ip), iat: nowS, exp });
    const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(request.headers.get("host") ?? new URL(request.url).host);
    return json({ ok: true, expires_at: exp, pairs_left: this.cfg.rate.sessionPairs }, 200, {
      "set-cookie": `${COOKIE}=${cookie}; Path=/api/lab; Max-Age=${this.cfg.sessionTtlS}; HttpOnly; SameSite=Strict${local ? "" : "; Secure"}`,
    });
  }

  /** Cloudflare's siteverify: the token must pass, come from the Lab's own widget (action `lab`) and from our hostname. Fails closed. */
  async verifyTurnstile(secret: string, token: unknown, ip: string): Promise<boolean> {
    return verifyTurnstile(this.env.fetch, { secret, token, ip, action: "lab", hosts: this.cfg.allowedHosts, url: this.cfg.turnstile?.verifyUrl });
  }

  // ---- run -----------------------------------------------------------------------------------------------------

  async run(request: Request, ip: string): Promise<Response> {
    if (!this.sameOrigin(request)) return refuse(403, "forbidden", MESSAGES.forbidden);
    if (!this.live || !this.ledger) return refuse(503, "not_configured", MESSAGES.not_configured);
    const parsed = await this.body(request);
    if (!parsed.ok) return parsed.response;
    const asked = typeof parsed.value.question === "string" ? parsed.value.question.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim() : "";
    if (!asked) return refuse(400, "bad_request", MESSAGES.bad_request);
    if (asked.length > MAX_CHARS) return refuse(400, "too_long", MESSAGES.too_long);

    const session = this.session(request, ip);
    if (!session) return refuse(401, "session_required", MESSAGES.session_required);

    // Every limit is checked before any is counted, and before anything upstream is called.
    const now = this.env.now();
    const r = this.cfg.rate;
    const used = this.sessionPairs.get(session.sid) ?? 0;
    const waits: [string, number | null, string][] = [
      ["session", used >= r.sessionPairs ? 1 : null, MESSAGES.rate_session],
      ["ip_burst", this.ipBurst.peek(ip, now), MESSAGES.rate_ip],
      ["ip_day", this.ipDay.peek(ip, now), MESSAGES.rate_ip],
      ["global_burst", this.globalBurst.peek("all", now), MESSAGES.rate_global],
    ];
    await this.ledger.ensure();
    if (this.ledger.pairsToday >= r.globalDay) waits.push(["global_day", 1, MESSAGES.rate_global_day]);
    const hit = waits.find(([, wait]) => wait !== null);
    if (hit) {
      const retry = Math.ceil((hit[1] as number) / 1000);
      return refuse(429, "rate_limited", hit[2], { scope: hit[0], retry_after_s: hit[0] === "session" || hit[0] === "global_day" ? null : retry }, hit[0] === "session" || hit[0] === "global_day" ? {} : { "retry-after": String(retry) });
    }
    this.ipBurst.hit(ip, now);
    this.ipDay.hit(ip, now);
    this.globalBurst.hit("all", now);
    this.sessionPairs.set(session.sid, used + 1);
    if (this.sessionPairs.size > 5_000) this.sessionPairs.clear();

    return this.stream(asked, ip, request.signal);
  }

  /** The response: an event stream the pair's two runs write into. A browser that leaves ends both runs. */
  private stream(question: string, ip: string, signal: AbortSignal): Response {
    const encoder = new TextEncoder();
    const abort = new AbortController();
    const onAbort = () => abort.abort("client");
    signal.addEventListener("abort", onAbort, { once: true });
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let closed = false;

    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        const write = (text: string) => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(text));
          } catch {
            closed = true;
          }
        };
        // a comment every 15 seconds keeps Cloudflare's edge from closing a run that is only thinking
        heartbeat = setInterval(() => write(": ping\n\n"), 15_000);
        void this.pair(question, this.visitorId(ip), abort.signal, (type, payload) => write(sseFrame(type, payload))).finally(() => {
          clearInterval(heartbeat);
          signal.removeEventListener("abort", onAbort);
          closed = true;
          try {
            controller.close();
          } catch {
            /* the browser has gone */
          }
        });
      },
      cancel: () => {
        closed = true;
        clearInterval(heartbeat);
        abort.abort("client");
      },
    });
    return new Response(body, { status: 200, headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
  }

  /** One question on the two arms. Haiku runs only if the day's budget has room and a slot is free; Super always tries. */
  private async pair(question: string, visitor: string, signal: AbortSignal, send: (type: string, payload: unknown) => void): Promise<void> {
    const ledger = this.ledger!;
    try {
      const reservation = await ledger.reserve();
      const haikuSlot = reservation ? await this.slots.haiku.acquire(0) : null;
      const notices: { code: string; message: string }[] = [];
      let haiku: "live" | "capped" | "unavailable" | "busy" = "live";
      if (!reservation) {
        haiku = (await ledger.haiku()) === "capped" ? "capped" : "unavailable";
        notices.push({ code: `haiku_${haiku}`, message: haiku === "capped" ? NOTICES.haiku_capped : NOTICES.haiku_unavailable });
      } else if (!haikuSlot) {
        haiku = "busy";
        await ledger.release(reservation);
        notices.push({ code: "haiku_busy", message: NOTICES.haiku_busy });
      }
      void ledger.notePair();
      send("plan", { arms: { haiku, super: "live" }, notices, queue_wait_ms: this.cfg.queueWaitMs });

      const runs = [this.runArm("super", question, visitor, signal, send)];
      if (haiku === "live") runs.push(this.runArm("haiku", question, visitor, signal, send, { reservation: reservation!, slot: haikuSlot! }));
      await Promise.allSettled(runs);
      if (reservation) await ledger.release(reservation); // a no-op once the run has settled it; frees it if the run failed first
      send("end", { ok: true });
    } catch (e) {
      (this.env.log ?? console.error)(`lab: a pair failed (${(e as Error).message})`);
      send("end", { ok: false });
    }
  }

  private upstreamHeaders(visitor: string, accept: string) {
    return { authorization: `Bearer ${this.cfg.server.key}`, "x-visitor-id": visitor, "content-type": "application/json", accept };
  }

  private async runArm(
    arm: Arm, question: string, visitor: string, outer: AbortSignal, send: (type: string, payload: unknown) => void,
    held?: { reservation: { id: number; usd: number }; slot: () => void },
  ): Promise<void> {
    const { server } = this.cfg;
    const ledger = this.ledger!;
    const settle = async (usd: number, cutOff: boolean) => {
      if (held) await ledger.settle(held.reservation, usd, cutOff);
    };

    let slot = held?.slot ?? null;
    if (!slot) {
      slot = await this.slots[arm].acquire(this.cfg.queueWaitMs, outer, (position) => send("queued", { arm, position, wait_ms: this.cfg.queueWaitMs }));
    }
    if (!slot) {
      if (held) await ledger.release(held.reservation);
      if (!outer.aborted) send("fallback", { arm, reason: "busy", message: NOTICES.super_busy });
      return;
    }

    const clock = this.env.now;
    const started = clock();
    const control = new AbortController();
    const stop = () => control.abort(outer.reason ?? "client");
    outer.addEventListener("abort", stop, { once: true });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      control.abort("timeout");
    }, this.cfg.timeoutMs[arm]);

    const collector = new RunCollector(arm, question, this.cfg.limits);
    // a run the server holds in its queue for the model holds this slot too: past its start deadline it is let go
    let notStarted = false;
    const startTimer = setTimeout(() => {
      if (!collector.began) {
        notStarted = true;
        control.abort("start");
      }
    }, this.cfg.startMs[arm]);
    let status: RunStatus = "success";
    let error: string | null = null;
    let limit: string | null = null;
    let threadId: string | null = null;
    try {
      const created = await this.env.fetch(`${server.url}/threads`, {
        method: "POST", headers: this.upstreamHeaders(visitor, "application/json"), signal: control.signal,
        body: JSON.stringify({ metadata: { lab: true, arm } }),
      });
      if (!created.ok) throw new UpstreamError(`the agent server refused a new thread (${created.status})`);
      threadId = ((await created.json()) as { thread_id?: string }).thread_id ?? null;
      if (!threadId) throw new UpstreamError("the agent server sent no thread");

      // The same body Ask sends (the visitor's one message and the section they are looking at), on the arm's own agent,
      // tagged for Langfuse. recursion_limit is a backstop under the collector's own caps.
      const res = await this.env.fetch(`${server.url}/threads/${threadId}/runs/stream`, {
        method: "POST", headers: this.upstreamHeaders(visitor, "text/event-stream"), signal: control.signal,
        body: JSON.stringify({
          assistant_id: AGENTS[arm],
          input: { messages: [{ type: "human", content: `${question}\n\n(The visitor is looking at the site plan.)` }] },
          stream_mode: ["values", "messages-tuple"], multitask_strategy: "reject",
          config: { recursion_limit: 80, tags: ["lab", `arm:${arm}`], metadata: { lab: true, arm } },
        }),
      });
      if (!res.ok || !res.body) throw new UpstreamError(`the agent server answered ${res.status}`);
      for await (const event of readSse(res.body)) {
        for (const e of collector.push(event, clock() - started)) forward(send, arm, e);
        const breach = collector.breach();
        if (breach) {
          status = "limit";
          limit = breach.limit;
          error = `Stopped: ${breach.detail}.`;
          break;
        }
        if (event.event === "error") status = "error";
      }
    } catch (e) {
      if (notStarted) {
        status = "timeout";
        limit = "queue";
        error = `The agent server didn't start this run within ${Math.round(this.cfg.startMs[arm] / 1000)} seconds (it queues a run until ${arm === "super" ? "Super's GPU has room" : "its model has room"}), so it was stopped.`;
      } else if (timedOut) {
        status = "timeout";
        limit = "time";
        error = `Stopped after ${Math.round(this.cfg.timeoutMs[arm] / 1000)} seconds.`;
      } else if (outer.aborted) {
        status = "cancelled";
      } else {
        status = "error";
        error = e instanceof UpstreamError ? e.message : "the agent server can't be reached right now";
        (this.env.log ?? console.error)(`lab: ${arm} run failed (${(e as Error).message})`);
      }
    } finally {
      clearTimeout(timer);
      clearTimeout(startTimer);
      outer.removeEventListener("abort", stop);
      control.abort("done");
      slot();
    }
    const unfinished = status !== "success";
    if (unfinished && threadId && collector.run) void this.cancelUpstream(threadId, collector.run, visitor);

    const total = clock() - started;
    const summary = collector.summary(status, total, { error, limit });
    // the count changes at once; the store write follows the browser's answer, so a slow store never holds the answer back
    const saved = settle(summary.cost_usd ?? 0, unfinished);
    send("done", { arm, summary });
    await saved;
  }

  private async cancelUpstream(threadId: string, runId: string, visitor: string) {
    try {
      await this.env.fetch(`${this.cfg.server.url}/threads/${threadId}/runs/${runId}/cancel`, {
        method: "POST", headers: this.upstreamHeaders(visitor, "application/json"), signal: AbortSignal.timeout(5_000),
      });
    } catch {
      /* best effort: the run's own caps and the server's timeouts end it */
    }
  }

  // ---- sparks --------------------------------------------------------------------------------------------------

  async sparksReport(_request: Request, ip: string): Promise<Response> {
    const now = this.env.now();
    if (this.readsIp.peek(ip, now) !== null) return refuse(429, "rate_limited", MESSAGES.rate_ip);
    this.readsIp.hit(ip, now);
    if (!this.cfg.prometheusUrl) return refuse(503, "not_configured", "Serving numbers are off right now.");
    if (this.sparks && now - this.sparks.at < 15_000) return json(this.sparks.report, 200, { "cache-control": "public, max-age=15" });
    this.sparksInFlight ??= fetchSparks(this.env.fetch, this.cfg.prometheusUrl, now).finally(() => (this.sparksInFlight = null));
    try {
      const report = await this.sparksInFlight;
      if (report.tiles.every((t) => t.value === null)) return refuse(502, "unreachable", "Prometheus can't be reached right now.");
      this.sparks = { at: now, report };
      return json(report, 200, { "cache-control": "public, max-age=15" });
    } catch {
      return refuse(502, "unreachable", "Prometheus can't be reached right now.");
    }
  }
}

class UpstreamError extends Error {}

function forward(send: (type: string, payload: unknown) => void, arm: Arm, e: Emit) {
  const { type, ...rest } = e;
  send(type, { arm, ...rest });
}
