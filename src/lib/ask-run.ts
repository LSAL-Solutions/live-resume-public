// What the landing's "Ask my agent" drawer needs from one run of Ask on the agent server, as pure code (no DOM, no Node,
// no astro:env), so the page script (scripts/ask.ts), the proxy (pages/api/agent) and the tests all read a run the same way.
//
//   - the messages the drawer shows when Ask is busy or can't be reached (the same words /api/ask answers with)
//   - AskRun: a run's event stream (LangGraph's `metadata`, `messages` and `values` events, as the proxy passes them on)
//     read into the run's id, the answer as it streams, and how the run failed, if it did
//   - the run's trace in Langfuse: its id (the first 16 bytes of SHA-256 of the run id, hex, as lib/lab/collector.ts and the
//     agent server work it out), the base URL the site is configured with, and the link they make
import type { SseEvent } from "./lab/sse.ts";

/** The visitor's agent-server thread, kept in the tab: the key components/harness-build/AskChat.jsx keeps it under, so the
 *  drawer and /build's Ask talk on one thread (the test reads AskChat.jsx to keep the two the same). */
export const THREAD_KEY = "hb-ask-agent-thread";

export const BUSY = "Leo's agent is busy right now. Try again in a minute, or talk to Leo directly.";
export const OFFLINE = "I can’t reach the model right now. Try again in a moment, or talk to Leo directly.";
/** What the drawer offers beside the line of a refusal from the proxy's guard (lib/ask-guard.ts): a way to reach Leo when the
 *  visit's, the address's or the whole site's allowance is used up (`email`), a way to start another conversation when this one
 *  is full (`fresh`), or the line alone (`null`). Keyed by the refusal's `code`; a refusal whose code is not here (the agent
 *  server's own 429, say) is not the guard's, and the drawer says BUSY or OFFLINE instead of its words. */
export type Help = "email" | "fresh";
export const REFUSALS: Record<string, Help | null> = {
  session_limit: "email", address_day: "email", global_day: "email", global_spend: "email",
  thread_limit: "fresh",
  address_burst: null, busy: null, thread_rate: null, read_rate: null, session_rate: null,
};
/** The refusal for a run, a new thread or a cancel that has no session: the drawer passes the bot check and asks again. */
export const SESSION_REQUIRED = "session_required";

/** What the drawer says while the agent has not started to answer (as /build's Ask does). */
export const WAITING = "Checking the write-ups…";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** A message's text: a string, or the text parts of a list of content blocks (reasoning blocks are not text). */
export function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => (typeof part === "string" ? part : part && part.type === "text" && typeof part.text === "string" ? part.text : ""))
    .join("");
}

const isAi = (m: Json | null | undefined) => typeof m?.type === "string" && /^ai/i.test(m.type);

/** One run of Ask, read from its event stream as the events arrive. */
export class AskRun {
  /** The run's id, from the stream's first event (`metadata`). */
  runId: string | null = null;
  /** What the server said when the run failed (`error` event); the drawer shows its own words, not this. */
  error: string | null = null;
  /** Whether the stream said it was over (`end`). */
  ended = false;
  private messageId: string | null = null;
  private streamed = "";
  private final = "";

  /** The answer so far: the model's last message once the run's state has it, otherwise what has streamed of it. */
  get text(): string {
    return (this.final || this.streamed).trim();
  }

  push(event: SseEvent): void {
    if (event.event === "end") {
      this.ended = true;
      return;
    }
    let data: unknown;
    try {
      data = JSON.parse(event.data);
    } catch {
      if (event.event === "error") this.error = event.data.slice(0, 500); // an error in plain words
      return;
    }
    if (event.event === "metadata") {
      const id = (data as Json | null)?.run_id;
      if (typeof id === "string" && id && !this.runId) this.runId = id;
    } else if (event.event === "messages") {
      // messages-tuple: [chunk, metadata]
      const chunk = (Array.isArray(data) ? data[0] : data) as Json | null;
      if (isAi(chunk)) this.onChunk(chunk as Json);
    } else if (event.event === "values") {
      // the run's state, or [namespace, state] from a subgraph
      const state = (Array.isArray(data) && data.length === 2 && typeof data[0] === "string" ? data[1] : data) as Json | null;
      this.onValues(state);
    } else if (event.event === "error") {
      const detail = data as Json | string | null;
      this.error = String((typeof detail === "object" && detail ? detail.message ?? detail.error : detail) ?? event.data).slice(0, 500);
    }
  }

  // A run of tools has more than one model message: only the one that answers is the answer, so a new message starts
  // the text again, and a message that calls a tool has no answer in it.
  private onChunk(chunk: Json): void {
    const id = typeof chunk.id === "string" ? chunk.id : null;
    const calling = Array.isArray(chunk.tool_call_chunks) && chunk.tool_call_chunks.some((c: Json) => c?.name || c?.args);
    if (calling) {
      this.streamed = "";
      this.messageId = id;
      return;
    }
    const text = textOf(chunk.content);
    if (!text) return;
    if (id !== this.messageId) {
      this.streamed = "";
      this.messageId = id;
    }
    this.streamed += text;
  }

  // The run's state ends with the answer: the last model message after the visitor's own that calls no tool.
  private onValues(state: Json | null): void {
    const messages: Json[] = Array.isArray(state?.messages) ? state!.messages : [];
    let human = -1;
    messages.forEach((m, i) => { if (m?.type === "human") human = i; });
    const answer = [...messages.slice(human + 1)].reverse().find((m) => isAi(m) && !(Array.isArray(m.tool_calls) && m.tool_calls.length));
    const text = answer ? textOf(answer.content).trim() : "";
    if (text) this.final = text;
  }
}

/** The text as paragraphs: blank lines separate them. */
export const paragraphs = (text: string): string[] => text.split(/\n[ \t]*\n+/).map((p) => p.trim()).filter(Boolean);

/** The run's Langfuse trace id: the first 16 bytes of SHA-256 of its id, hex (the same as lib/lab/collector.ts's traceIdOf).
 *  Needs Web Crypto, which a browser has on https and localhost; where it is missing this rejects and there is no link. */
export async function traceIdOf(runId: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(runId));
  return [...new Uint8Array(digest).subarray(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The site's trace base, as configured (LANGFUSE_TRACES_URL, e.g. https://langfuse.ctechgrp.com/project/<id>/traces), or
 *  null when it is unset or is not a plain http(s) address: no sign-in, query or fragment in it, no trailing slash. */
export function cleanTraceBase(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password || url.search || url.hash) return null;
  return url.origin + url.pathname.replace(/\/+$/, "");
}

/** The link to a trace: the base and the trace id, or null when there is no base or the id is not a trace id. */
export function traceUrl(base: string | null, traceId: string): string | null {
  return base && /^[0-9a-f]{32}$/.test(traceId) ? `${base}/${traceId}` : null;
}

/** The link to an eval run's Langfuse session, every question of the run on one page: the trace base's `/traces` made
 *  `/sessions`, and the session id. Only an eval run's id (`eval-`, what agent-harness's langfuse_push.py --public makes and
 *  quantlay-infra's public-sessions.sh opens); null for anything else, or when the base does not end in `/traces`. */
export function sessionUrl(base: string | null, sessionId: string | null | undefined): string | null {
  if (!base || !base.endsWith("/traces") || !sessionId || !/^eval-[A-Za-z0-9._-]+$/.test(sessionId)) return null;
  return `${base.slice(0, -"/traces".length)}/sessions/${sessionId}`;
}
