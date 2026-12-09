// Ask's chat guard: what keeps the proxy in front of the agent server (pages/api/agent/[...path].ts) from being used to run
// up model tokens. Pure of Astro, like the Lab's server (lab/lab.ts), whose guards it reuses (lab/guards.ts: the counters,
// the slots, the signed session cookie) and whose Turnstile check it shares (turnstile.ts); its tests drive it with a stub
// for Cloudflare's siteverify and a clock they move.
//
//   status        what GET /api/agent tells the page: the Turnstile site key and whether this visitor has a session
//   startSession  POST /api/agent/session: a Turnstile token, checked with Cloudflare, buys a session cookie
//   admitThread   POST /api/agent/threads                           a session, and thread creation per address
//   admitRead     GET  /api/agent/threads/{id}                       per address, no session (it reads the visitor's own thread)
//   admitRun      POST /api/agent/threads/{id}/runs/stream           every limit below
//   admitCancel   POST /api/agent/threads/{id}/runs/{run}/cancel     a session, and nothing counted: stopping a run saves tokens
//
// The session. The page passes Turnstile once when the chat opens (action `ask`, hostname checked), and this sets a signed,
// HttpOnly, Secure, SameSite=Strict cookie, scoped to /api/agent, that lasts an hour, belongs to the address it was issued
// to, and is what every run, new thread and cancel must carry. Stateless, so a deploy doesn't end sessions; made with the
// agent server key under its own purpose, so a session the Lab signed is not an Ask session.
//
// Turnstile not configured (no site key and secret; dev without them): Ask on the agent server is off, as the Lab's live runs
// are. Every route above answers 503 `not_configured`, and GET /api/agent says `agent: false`, so the chat answers through
// /api/ask instead, as it does when there is no agent server. A dev server that wants the agent path sets the pair and
// TURNSTILE_VERIFY_URL (a stub's address) in .env, as the Lab's tests do.
//
// A run is admitted only if every one of these passes (limits are the defaults; each is a setting, lib/ask-config.ts):
//   - a valid session cookie                                                  401 session_required
//   - 20 questions per session                                                429 session_limit
//   - 12 questions per conversation (thread)                                  429 thread_limit
//   - per address: 10 questions in 10 minutes, 60 a UTC day                   429 address_burst, address_day
//   - everyone: 1,500 questions a UTC day, and an estimated US$5 a UTC day    429 global_day, global_spend
//   - everyone: 6 runs at once, 6 more waiting up to 20 s for a slot          429 busy
// Every counter is peeked before anything is counted and before anything upstream is called, and the counters are hit only
// when all of them pass (and again after a wait for a slot, when they may have moved): a request that fails one limit uses
// none of the others. A refusal is `{code, message, retry_after_s}`.
//
// The spend is an estimate: each admitted run counts `usdPerRun` (US$0.004 by default) against the day's cap. The Lab's
// ledger (lab/spend.ts) is Haiku's spend for the Lab, read from each run's usage and kept in the agent server's store; Ask's
// stream is passed through unread, and counting its runs there would also take them out of the Lab's own budget, so Ask's
// cap is its own counter.
//
// All of it is in this process: one replica, and a restart starts every count over. What backs it is the cap on the day's
// estimated spend, the Anthropic console's own limit, and the agent server's per-platform limits.
import { randomBytes } from "node:crypto";
import { BUSY } from "./ask-run.ts";
import { DayCounter, SlidingCounter, Slots, cookieValue, readJsonBody, signSession, verifySession, visitorHash, type Session } from "./lab/guards.ts";
import { verifyTurnstile } from "./turnstile.ts";

export const COOKIE = "ask_session";
const PURPOSE = "ask-session-v1";
const ACTION = "ask";
const MAX_BODY = 4096;
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export type AskLimits = {
  /** Questions per session. */
  sessionRuns: number;
  /** Questions per conversation (thread). */
  threadRuns: number;
  /** Questions per address in 10 minutes, and per UTC day. */
  addressBurst: number;
  addressDay: number;
  /** New threads per address in an hour; thread reads in 10 minutes; session starts in 10 minutes. */
  addressThreads: number;
  addressReads: number;
  addressSessions: number;
  /** Questions a UTC day across everyone, and the day's estimated spend cap, with the estimate for one run (US$). */
  globalDay: number;
  dailyUsd: number;
  usdPerRun: number;
  /** Runs at once, runs allowed to wait for a slot, and how long a run waits (ms). */
  slots: number;
  queue: number;
  queueWaitMs: number;
  /** The longest a run may hold its slot (ms): past it the run is cut and the slot freed, so a stuck run can't hold one forever. */
  holdMs: number;
};

export const DEFAULTS: { limits: AskLimits; sessionTtlS: number } = {
  limits: {
    sessionRuns: 20, threadRuns: 12, addressBurst: 10, addressDay: 60, addressThreads: 10, addressReads: 60, addressSessions: 6,
    globalDay: 1_500, dailyUsd: 5, usdPerRun: 0.004, slots: 6, queue: 6, queueWaitMs: 20_000, holdMs: 300_000,
  },
  sessionTtlS: 60 * 60,
};

export type AskConfig = {
  /** The key sessions and visitor hashes are made with: the résumé's agent server key. */
  key: string;
  /** Cloudflare Turnstile; Ask on the agent server is off without it. */
  turnstile: { siteKey: string; secret: string; verifyUrl?: string } | null;
  /** The hostnames Cloudflare may say a Turnstile token was solved on. */
  allowedHosts: string[];
  sessionTtlS: number;
  limits: AskLimits;
};

export type AskEnv = { fetch: typeof fetch; now: () => number };

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
const refuse = (status: number, code: string, message: string, retryS: number | null = null) =>
  json({ code, message, retry_after_s: retryS }, status, retryS === null ? {} : { "retry-after": String(retryS) });

const seconds = (ms: number) => Math.max(1, Math.ceil(ms / 1000));
/** "about a minute", "about 12 minutes", "about 2 hours". */
const about = (s: number) => (s < 90 ? "about a minute" : s < 90 * 60 ? `about ${Math.ceil(s / 60)} minutes` : `about ${Math.ceil(s / 3600)} hours`);

// What a refusal says, in the chat's voice (BUSY is the chat's own, ask-run.ts).
const WORDS = {
  not_configured: "Ask isn't switched on here.",
  session_required: "Confirm you're a person to ask a question.",
  bot_check: "I couldn't confirm you're a person. Try again, or talk to Leo directly.",
  too_large: "That request is too large.",
  bad_request: "That didn't come through. Try again.",
  session_rate: (s: number) => `That's a lot of checks from your address. Try again in ${about(s)}.`,
  session_limit: (l: AskLimits, s: number) => `That's the limit of ${l.sessionRuns} questions for one visit. You can ask more in ${about(s)}.`,
  thread_limit: (l: AskLimits) => `That's ${l.threadRuns} questions in this conversation, the most it can hold. Start a new conversation to keep going.`,
  address_burst: (l: AskLimits, s: number) => `That's ${l.addressBurst} questions in 10 minutes from your address. Try again in ${about(s)}.`,
  address_day: (l: AskLimits) => `That's the limit of ${l.addressDay} questions a day from your address. It starts over at 00:00 UTC.`,
  global_day: "Ask has answered all the questions it can for today. It starts over at 00:00 UTC.",
  global_spend: "Ask's budget for today is used up. It starts over at 00:00 UTC.",
  thread_rate: (l: AskLimits, s: number) => `That's ${l.addressThreads} new conversations in an hour from your address. Try again in ${about(s)}.`,
  read_rate: "That's a lot of requests from your address. Try again in a minute.",
} as const;

type Who = { session: Session; vid: string };
export type RunAdmission =
  | { ok: false; response: Response }
  /** `signal` aborts when the run has held its slot as long as it may; call `release` when the stream ends, however it ends. */
  | { ok: true; signal: AbortSignal; release: () => void };

export class AskGuard {
  readonly cfg: AskConfig;
  private readonly env: AskEnv;
  readonly slots: Slots;
  private readonly sessionRuns: SlidingCounter;
  private readonly threadRuns: SlidingCounter;
  private readonly addressBurst: SlidingCounter;
  private readonly addressDay: DayCounter;
  private readonly addressThreads: SlidingCounter;
  private readonly addressReads: SlidingCounter;
  private readonly addressSessions: SlidingCounter;
  private readonly globalDay: DayCounter;
  /** The day's estimated spend, in millionths of a dollar so the sums stay exact. */
  private readonly spend: DayCounter;
  private readonly runMicros: number;

  constructor(cfg: AskConfig, env: AskEnv) {
    const l = cfg.limits;
    this.cfg = cfg;
    this.env = env;
    this.slots = new Slots(l.slots, l.queue);
    this.sessionRuns = new SlidingCounter(l.sessionRuns, cfg.sessionTtlS * 1000);
    // a conversation's count lasts a day: longer than a visit, shorter than a tab left open for a week
    this.threadRuns = new SlidingCounter(l.threadRuns, DAY);
    this.addressBurst = new SlidingCounter(l.addressBurst, 10 * MIN);
    this.addressDay = new DayCounter(l.addressDay);
    this.addressThreads = new SlidingCounter(l.addressThreads, HOUR);
    this.addressReads = new SlidingCounter(l.addressReads, 10 * MIN);
    this.addressSessions = new SlidingCounter(l.addressSessions, 10 * MIN);
    this.globalDay = new DayCounter(l.globalDay);
    this.spend = new DayCounter(Math.round(l.dailyUsd * 1e6));
    this.runMicros = Math.max(1, Math.round(l.usdPerRun * 1e6));
  }

  /** Ask runs on the agent server only with the bot check; without it every route here is off. */
  get on(): boolean {
    return !!this.cfg.turnstile;
  }

  private vid(visitor: string) {
    return visitorHash(this.cfg.key, visitor);
  }

  private who(request: Request, visitor: string): Who | Response {
    if (!this.on) return refuse(503, "not_configured", WORDS.not_configured);
    const vid = this.vid(visitor);
    const session = verifySession(this.cfg.key, cookieValue(request.headers.get("cookie"), COOKIE), vid, Math.floor(this.env.now() / 1000), PURPOSE);
    return session ? { session, vid } : refuse(401, "session_required", WORDS.session_required);
  }

  /** A refusal when the request has no valid session (or Ask is off); `null` when it has one. Cheap: nothing is counted. */
  sessionRefusal(request: Request, visitor: string): Response | null {
    const who = this.who(request, visitor);
    return who instanceof Response ? who : null;
  }

  // ---- status ------------------------------------------------------------------------------------------------------

  status(request: Request, visitor: string): { turnstile: { site_key: string } | null; session: { expires_at: number } | null } {
    const who = this.on ? this.who(request, visitor) : null;
    return {
      turnstile: this.cfg.turnstile ? { site_key: this.cfg.turnstile.siteKey } : null,
      session: who && !(who instanceof Response) ? { expires_at: who.session.exp } : null,
    };
  }

  // ---- session -----------------------------------------------------------------------------------------------------

  async startSession(request: Request, visitor: string): Promise<Response> {
    const turnstile = this.cfg.turnstile;
    if (!turnstile) return refuse(503, "not_configured", WORDS.not_configured);
    const now = this.env.now();
    const vid = this.vid(visitor);
    const wait = this.addressSessions.peek(vid, now);
    if (wait !== null) return refuse(429, "session_rate", WORDS.session_rate(seconds(wait)), seconds(wait));
    this.addressSessions.hit(vid, now);

    const body = await readJsonBody(request, MAX_BODY);
    if (!body.ok) return body.reason === "too_large" ? refuse(413, "too_large", WORDS.too_large) : refuse(400, "bad_request", WORDS.bad_request);
    const token = body.value["cf-turnstile-response"] ?? body.value.token;
    const passed = await verifyTurnstile(this.env.fetch, {
      secret: turnstile.secret, token, ip: visitor, action: ACTION, hosts: this.cfg.allowedHosts, url: turnstile.verifyUrl,
    });
    if (!passed) return refuse(400, "bot_check", WORDS.bot_check);

    const nowS = Math.floor(now / 1000);
    const exp = nowS + this.cfg.sessionTtlS;
    const cookie = signSession(this.cfg.key, { sid: randomBytes(12).toString("hex"), vis: vid, iat: nowS, exp }, PURPOSE);
    const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(request.headers.get("host") ?? new URL(request.url).host);
    return json({ ok: true, expires_at: exp }, 200, {
      "set-cookie": `${COOKIE}=${cookie}; Path=/api/agent; Max-Age=${this.cfg.sessionTtlS}; HttpOnly; SameSite=Strict${local ? "" : "; Secure"}`,
    });
  }

  // ---- threads, reads, cancels -------------------------------------------------------------------------------------

  /** A refusal for a new thread, or `null` once it is counted against the address's hour. */
  admitThread(request: Request, visitor: string): Response | null {
    const who = this.who(request, visitor);
    if (who instanceof Response) return who;
    const now = this.env.now();
    const wait = this.addressThreads.peek(who.vid, now);
    if (wait !== null) return refuse(429, "thread_rate", WORDS.thread_rate(this.cfg.limits, seconds(wait)), seconds(wait));
    this.addressThreads.hit(who.vid, now);
    return null;
  }

  /** A refusal for reading a thread, or `null`. No session: it is the visitor's own thread, and a page reloading asks before it has one. */
  admitRead(visitor: string): Response | null {
    if (!this.on) return refuse(503, "not_configured", WORDS.not_configured);
    const now = this.env.now();
    const vid = this.vid(visitor);
    const wait = this.addressReads.peek(vid, now);
    if (wait !== null) return refuse(429, "read_rate", WORDS.read_rate, seconds(wait));
    this.addressReads.hit(vid, now);
    return null;
  }

  /** A refusal when there is no session; a cancel is never counted, so a visitor can always stop what they started. */
  admitCancel(request: Request, visitor: string): Response | null {
    return this.sessionRefusal(request, visitor);
  }

  // ---- runs --------------------------------------------------------------------------------------------------------

  /** Every limit, peeked in order and none counted: the session, then the conversation, the address, everyone. */
  private over(request: Request, visitor: string, thread: string, now: number): { who: Who } | { response: Response } {
    const who = this.who(request, visitor);
    if (who instanceof Response) return { response: who };
    const l = this.cfg.limits;
    const left = Math.max(1, who.session.exp - Math.floor(now / 1000));
    const perThread = this.threadRuns.peek(thread, now);
    const burst = this.addressBurst.peek(who.vid, now);
    const day = this.addressDay.peek(who.vid, now);
    const all = this.globalDay.peek("all", now);
    const money = this.spend.peek("all", now, this.runMicros);
    if (this.sessionRuns.peek(who.session.sid, now) !== null) return { response: refuse(429, "session_limit", WORDS.session_limit(l, left), left) };
    if (perThread !== null) return { response: refuse(429, "thread_limit", WORDS.thread_limit(l)) };
    if (burst !== null) return { response: refuse(429, "address_burst", WORDS.address_burst(l, seconds(burst)), seconds(burst)) };
    if (day !== null) return { response: refuse(429, "address_day", WORDS.address_day(l), seconds(day)) };
    if (all !== null) return { response: refuse(429, "global_day", WORDS.global_day, seconds(all)) };
    if (money !== null) return { response: refuse(429, "global_spend", WORDS.global_spend, seconds(money)) };
    return { who };
  }

  /** Admit one question on `thread`, or refuse it. Counted only once a slot is held and every limit still passes; the caller
   *  holds the slot until it calls `release`, and has `signal` to stop the upstream run at the hold limit. */
  async admitRun(request: Request, visitor: string, thread: string): Promise<RunAdmission> {
    thread = thread.toLowerCase();
    const first = this.over(request, visitor, thread, this.env.now());
    if ("response" in first) return { ok: false, response: first.response };

    const l = this.cfg.limits;
    const slot = await this.slots.acquire(l.queueWaitMs, request.signal);
    if (!slot) return { ok: false, response: refuse(429, "busy", BUSY, seconds(l.queueWaitMs)) };
    // the counters, and the session, may have moved while the run waited for its slot
    const now = this.env.now();
    const second = this.over(request, visitor, thread, now);
    if ("response" in second) {
      slot();
      return { ok: false, response: second.response };
    }
    const { who } = second;
    this.sessionRuns.hit(who.session.sid, now);
    this.threadRuns.hit(thread, now);
    this.addressBurst.hit(who.vid, now);
    this.addressDay.hit(who.vid, now);
    this.globalDay.hit("all", now);
    this.spend.hit("all", now, this.runMicros);

    const cut = new AbortController();
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      clearTimeout(hold);
      slot();
    };
    const hold = setTimeout(() => {
      cut.abort("hold");
      release();
    }, l.holdMs);
    (hold as { unref?: () => void }).unref?.();
    return { ok: true, signal: cut.signal, release };
  }
}

/** A run's stream with a duty to `release` its slot once the stream is over: read to its end, failed, or cancelled by a browser
 *  that has left. Once, however it ends. */
export function holdWhile(body: ReadableStream<Uint8Array>, release: () => void): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await reader.read();
        if (done) {
          release();
          controller.close();
        } else controller.enqueue(value);
      } catch (e) {
        release();
        controller.error(e);
      }
    },
    cancel(reason) {
      release();
      return reader.cancel(reason);
    },
  });
}
