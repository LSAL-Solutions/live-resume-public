// The landing drawer's question to the agent, as plain fetch (no React, no LangGraph SDK: assistant-ui and the SDK are
// /build's, and the landing stays plain DOM). It asks the way /build's Ask does (components/harness-build/AskAgent.jsx):
// GET /api/agent says whether Ask runs on the agent server here; if it does, the visitor has one thread, kept in this tab
// under the key /build keeps it under, and each question is a streamed run of the "ask" agent through /api/agent, with the
// place the visitor is looking at as the run's context. If it doesn't, the question goes to POST /api/ask with the
// conversation, as /build's local Ask does.
//
// The proxy is guarded (lib/ask-guard.ts): a new thread and a run need the session a Turnstile pass buys, which the page gets
// when the chat opens (prepare, below; scripts/ask-session.ts), and every limit it enforces comes back as a refusal with a
// line to show: its own words, and a way to reach Leo or to start a new conversation where that is what the visitor can do.
//
// A run's events are read by lib/lab/sse.ts (readSse) and lib/ask-run.ts (AskRun), the same readers the Lab's route and
// tests use, and the answer is handed to the page as text as it streams. The page puts it in with textContent, never as
// markup. When the run is over and the site has a Langfuse trace base (LANGFUSE_TRACES_URL, delivered by GET /api/agent), the
// reply carries the link to the run's trace.
import { readSse } from "../lib/lab/sse";
import { AskRun, BUSY, OFFLINE, REFUSALS, THREAD_KEY, traceIdOf, traceUrl, type Help } from "../lib/ask-run";
import { SessionError, agentInfo, ensureSession, withSession } from "./ask-session";

export type Turn = { role: "user" | "assistant"; content: string };
export type Reply = {
  /** The answer, or the line that says why there is none (busy, offline). */
  text: string;
  /** True when `text` is such a line rather than an answer. */
  failed: boolean;
  /** The link to the run's trace in Langfuse, when there is one. */
  trace: string | null;
  /** What to offer beside a refusal's line: a way to email Leo, or to start a new conversation. */
  help: Help | null;
};
export type Asking = {
  /** What the visitor is looking at, as Ask's context knows it (lib/landing.ts lookingFor). */
  looking: string;
  /** The conversation before this question, for the answer path that has no thread (/api/ask). */
  history: Turn[];
  /** The answer so far, each time it grows. */
  onText: (text: string) => void;
};

// A run that says nothing for this long is given up on; the agent server may keep a run queued for a model for a while, but
// it says so when it starts it.
const IDLE_MS = 90_000;
const HEADERS = { "content-type": "application/json" };

const read = (key: string): string | null => { try { return sessionStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string | null): void => {
  try { if (value == null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, value); } catch { /* no storage: the thread lasts the page */ }
};

class Refused extends Error {
  readonly line: string;
  readonly help: Help | null;
  constructor(line: string, help: Help | null = null) {
    super(line);
    this.line = line;
    this.help = help;
  }
}
// What a refusal from the proxy says. The guard's own (a code in REFUSALS) carry their words and what to offer beside them; the
// agent server's (busy for a visitor's second run at once, 409, and its own limits, 429) are BUSY, and the rest OFFLINE.
async function refusal(res: Response): Promise<Refused> {
  const body = (await res.json().catch(() => null)) as { code?: unknown; message?: unknown } | null;
  const code = typeof body?.code === "string" ? body.code : "";
  if (code in REFUSALS && typeof body?.message === "string" && body.message.trim()) return new Refused(body.message.trim().slice(0, 400), REFUSALS[code]);
  return new Refused(res.status === 429 || res.status === 409 ? BUSY : OFFLINE);
}

// The visitor's thread: the one kept in this tab if the server still has it, otherwise a new one.
let thread: string | null = null;
async function threadId(signal: AbortSignal): Promise<string> {
  if (thread) return thread;
  const kept = read(THREAD_KEY);
  if (kept) {
    // a read the proxy limits is not a thread the server has lost: keep it
    const alive = await fetch(`/api/agent/threads/${encodeURIComponent(kept)}`, { signal }).then((res) => res.ok || res.status === 429, () => false);
    if (alive) return (thread = kept);
    write(THREAD_KEY, null);
  }
  const res = await withSession(() => fetch("/api/agent/threads", { method: "POST", headers: HEADERS, body: "{}", signal }));
  if (!res.ok) throw await refusal(res);
  const made = (await res.json().catch(() => null)) as { thread_id?: unknown } | null;
  if (typeof made?.thread_id !== "string") throw new Refused(OFFLINE);
  write(THREAD_KEY, made.thread_id);
  return (thread = made.thread_id);
}

const failure = (text: string, help: Help | null = null): Reply => ({ text, failed: true, trace: null, help });

async function viaAgent(question: string, o: Asking, traces: string | null): Promise<Reply> {
  // the session first, outside the idle clock: a visitor the bot check needs may take longer than a quiet run is allowed to
  try { await ensureSession(); } catch (e) { return e instanceof SessionError ? failure(e.message, "email") : failure(OFFLINE); }
  const run = new AskRun();
  const stop = new AbortController();
  let idle = 0;
  const alive = () => { clearTimeout(idle); idle = window.setTimeout(() => stop.abort(), IDLE_MS); };
  try {
    alive();
    const id = await threadId(stop.signal);
    const res = await withSession(() => fetch(`/api/agent/threads/${id}/runs/stream`, {
      method: "POST", headers: { ...HEADERS, accept: "text/event-stream" }, signal: stop.signal,
      body: JSON.stringify({
        assistant_id: "ask", input: { messages: [{ type: "human", content: question }] },
        stream_mode: ["messages-tuple", "values"], context: { looking: o.looking },
      }),
    }));
    if (res.status === 404) { thread = null; write(THREAD_KEY, null); } // the server lost the thread: the next question makes a new one
    if (!res.ok || !res.body) throw await refusal(res);
    let shown = "";
    for await (const event of readSse(res.body)) {
      alive();
      run.push(event);
      if (run.text !== shown) o.onText((shown = run.text));
    }
  } catch (e) {
    // A refusal before any answer is the whole reply; a stream that broke after one keeps what came.
    if (e instanceof Refused) return failure(e.line, e.help);
    if (e instanceof SessionError) return failure(e.message, "email");
  } finally {
    clearTimeout(idle);
  }
  const trace = await traceFor(run.runId, traces);
  return run.text ? { text: run.text, failed: false, trace, help: null } : { ...failure(OFFLINE), trace };
}

async function traceFor(runId: string | null, base: string | null): Promise<string | null> {
  if (!runId || !base) return null;
  try { return traceUrl(base, await traceIdOf(runId)); } catch { return null; } // no Web Crypto (plain http): no link
}

// The answer path with no agent server: /api/ask takes the conversation's last turns and answers, or says why it can't.
async function viaAsk(question: string, o: Asking): Promise<Reply> {
  const messages = [...o.history, { role: "user", content: question }].slice(-8);
  const res = await fetch("/api/ask", { method: "POST", headers: HEADERS, body: JSON.stringify({ messages, looking: o.looking }) }).catch(() => null);
  const data = (res ? await res.json().catch(() => null) : null) as { answer?: unknown; error?: unknown } | null;
  const answer = typeof data?.answer === "string" ? data.answer.trim() : "";
  return answer ? { text: answer, failed: !res?.ok, trace: null, help: null } : failure(OFFLINE);
}

/** Ask the agent a question: streams the answer to `onText` and resolves with the reply once the run is over. Never rejects. */
export async function ask(question: string, o: Asking): Promise<Reply> {
  const { agent, traces } = await agentInfo();
  return agent ? viaAgent(question, o, traces) : viaAsk(question, o);
}

/** The chat has opened: find out whether Ask runs on the agent server and, if it does and the visitor has no session, pass the
 *  bot check now, so a person who types a question next doesn't wait on it. A failure here is left to the first question to
 *  meet (and try again), since the visitor has not asked for anything yet. */
export function prepare(): void {
  void agentInfo().then((info) => (info.agent ? ensureSession() : undefined)).catch(() => {});
}

/** The next question starts a new conversation: the kept thread is let go. */
export function forgetThread(): void {
  thread = null;
  write(THREAD_KEY, null);
}
