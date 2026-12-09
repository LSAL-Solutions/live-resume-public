import type { APIRoute } from "astro";
import { agentServer, agentVisitor, traceBase } from "../../../lib/agent-server";
import { askGuard } from "../../../lib/ask-config";
import { holdWhile } from "../../../lib/ask-guard";
import { LOOKING } from "../../../lib/ask-notes";
import { readJsonBody } from "../../../lib/lab/guards";
import { visitorOf } from "../../../lib/limits";

export const prerender = false;

// Ask's chat on the agent server (lib/agent-server.ts): the few LangGraph SDK routes the chat uses, as the visitor,
// with the résumé's key added here. The chat's runtime (assistant-ui's LangGraph runtime, components/harness-build/
// AskPalette.jsx) sees the server's own answers; everything else is refused.
//   GET  /api/agent                                  whether Ask runs on the agent server here, where its traces open, and the bot check:
//                                                    { agent, traces, turnstile: { site_key } | null, session: { expires_at } | null }
//   POST /api/agent/session                          a Turnstile token for a session cookie (lib/ask-guard.ts)
//   POST /api/agent/threads                          a thread for this visitor
//   GET  /api/agent/threads/{id}                     its messages, to pick a conversation up after a reload
//   POST /api/agent/threads/{id}/runs/stream         a run of Ask on the visitor's question (SSE)
//   POST /api/agent/threads/{id}/runs/{run}/cancel   stopping it
// Public, so guarded (lib/ask-guard.ts, settings in lib/ask-config.ts): a run, a new thread and a cancel need the session
// cookie a Turnstile pass buys, and every limit is peeked before anything goes upstream. A refusal is
// { code, message, retry_after_s }, with 401 for a missing session and 429 for a limit.
// A run's body is rebuilt here: the agent is Ask's, the input is the visitor's one message (500 characters at most)
// with the section they are looking at as a plain trailer (the agent's prompt reads "the visitor's current section"
// from the message; the harness's run context has no field for it, and the model never sees that context), and
// nothing else goes through (no config, no context, no checkpoint, no command: a visitor never answers what a
// paused run asks).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODES = new Set(["messages-tuple", "values", "updates"]);
const MAX_CHARS = 500;
const MAX_BODY = 64 * 1024; // a run's body is one message and a few settings; a long paste still fits, and is cut to MAX_CHARS below
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

// The visitor's message as LangGraph takes it: text only, whether the runtime sent a string or text parts.
function question(value: unknown): { type: "human"; content: string; id?: string } | null {
  if (!Array.isArray(value) || value.length !== 1) return null;
  const m = value[0] as { type?: unknown; role?: unknown; content?: unknown; id?: unknown };
  if (m?.type !== "human" && m?.role !== "user") return null;
  const text = typeof m.content === "string" ? m.content
    : Array.isArray(m.content) ? m.content.filter((p) => p?.type === "text" && typeof p.text === "string").map((p) => p.text).join("\n") : "";
  if (!text.trim()) return null;
  return { type: "human", content: text.trim().slice(0, MAX_CHARS), ...(typeof m.id === "string" && m.id.length <= 64 ? { id: m.id } : {}) };
}

export const ALL: APIRoute = async ({ params, request, clientAddress }) => {
  const server = agentServer();
  const guard = askGuard();
  const visitor = visitorOf(request, clientAddress);
  const path = (params.path ?? "").split("/").filter(Boolean);
  if (!path.length) {
    if (request.method !== "GET") return json({ code: "not_found" }, 404);
    // Ask is on the agent server only with the bot check (lib/ask-guard.ts); without it the chat answers through /api/ask
    if (!server || !guard?.on) return json({ agent: false, traces: null, turnstile: null, session: null });
    return json({ agent: true, traces: traceBase(), ...guard.status(request, visitor) });
  }
  if (!server || !guard) return json({ code: "not_configured", message: "Ask isn't connected to the agent server here." }, 503);

  if (path[0] === "session" && path.length === 1) return request.method === "POST" ? guard.startSession(request, visitor) : json({ code: "not_found" }, 404);

  const up = (to: string, init: { method: string; body?: unknown; stream?: boolean; signal?: AbortSignal }) => fetch(server.url + to, {
    method: init.method,
    headers: {
      authorization: `Bearer ${server.key}`, "x-visitor-id": agentVisitor(server, visitor),
      "content-type": "application/json", accept: init.stream ? "text/event-stream" : "application/json",
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: init.signal ?? request.signal,
  });
  const pass = async (res: Response) => {
    const data = await res.json().catch(() => null);
    return json(data ?? { code: "bad_gateway" }, res.ok ? res.status : res.status >= 500 ? 502 : res.status);
  };
  const [head, id, sub, run, verb] = path;
  if (head !== "threads") return json({ code: "not_found" }, 404);

  try {
    if (request.method === "POST" && path.length === 1) {
      const refused = guard.admitThread(request, visitor);
      return refused ?? pass(await up("/threads", { method: "POST", body: {} }));
    }

    if (!UUID.test(id ?? "")) return json({ code: "not_found" }, 404);
    if (request.method === "GET" && path.length === 2) {
      const refused = guard.admitRead(visitor);
      if (refused) return refused;
      const res = await up(`/threads/${id}`, { method: "GET" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) return json(data ?? { code: "bad_gateway" }, res.ok ? 502 : res.status);
      return json({ thread_id: data.thread_id, status: data.status, values: { messages: data.values?.messages ?? [] } });
    }

    if (request.method === "POST" && path.length === 4 && sub === "runs" && run === "stream") {
      const early = guard.sessionRefusal(request, visitor); // before the body is read: no session, no work
      if (early) return early;
      const read = await readJsonBody(request, MAX_BODY);
      const body = (read.ok ? read.value : null) as { input?: { messages?: unknown }; stream_mode?: unknown; context?: { looking?: unknown } } | null;
      const message = question(body?.input?.messages);
      if (!message) return json({ code: "invalid_request", message: "A run takes the visitor's one message." }, read.ok || read.reason !== "too_large" ? 400 : 413);
      const sent = Array.isArray(body?.stream_mode) ? body.stream_mode : [body?.stream_mode];
      const modes = sent.filter((m: unknown) => typeof m === "string" && MODES.has(m));
      const wanted = body?.context?.looking;
      const looking = typeof wanted === "string" && LOOKING.includes(wanted) ? wanted : LOOKING[0];
      const asked = { ...message, content: `${message.content}\n\n(The visitor is looking at ${looking}.)` };
      // Every limit is peeked, a slot is held and the run is counted here; the slot is freed when the stream ends, however it ends.
      const admitted = await guard.admitRun(request, visitor, id);
      if (!admitted.ok) return admitted.response;
      let streaming = false;
      try {
        const res = await up(`/threads/${id}/runs/stream`, { method: "POST", stream: true, signal: AbortSignal.any([request.signal, admitted.signal]), body: {
          assistant_id: server.ask, input: { messages: [asked] }, stream_mode: modes.length ? modes : ["messages-tuple", "values"],
          multitask_strategy: "reject",
        } });
        if (!res.ok || !res.body) return await pass(res);
        streaming = true;
        return new Response(holdWhile(res.body, admitted.release), { status: 200, headers: { "content-type": "text/event-stream", "cache-control": "no-store", "x-accel-buffering": "no" } });
      } finally {
        if (!streaming) admitted.release();
      }
    }

    if (request.method === "POST" && path.length === 5 && sub === "runs" && UUID.test(run ?? "") && verb === "cancel") {
      const refused = guard.admitCancel(request, visitor); // a session is needed, and nothing is counted
      return refused ?? pass(await up(`/threads/${id}/runs/${run}/cancel`, { method: "POST" }));
    }
  } catch (e) {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    return json({ code: "unreachable", message: "The agent server can't be reached right now." }, 502);
  }
  return json({ code: "not_found" }, 404);
};
