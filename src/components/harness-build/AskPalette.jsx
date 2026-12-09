/** @jsxImportSource react */
// Ask, the floating chat: specs/Ask Palette.dc.html (the design's DCLogic component), built on assistant-ui. mode
// "landing" sits over the Harness Build landing and follows what the visitor is looking at (window.__hbFocus); mode
// "page" sits on a page of its own, about `current` (no page uses it now that the case studies are gone).
//
// In place of the design's "Ask Leo's agent" button, the chat waits as a floating composer in the landing's ink and
// type (owner, 2026-10-08): typing into it, or tapping it, morphs it open into the chat, whose composer it becomes —
// assistant-ui's mobile composer (elements/mobile-composer): quick prompts above the field while the keyboard is
// down, the send button turning to stop while the agent answers, a grabber below (on a phone; tap it to close) or
// "return to send". One element does both: it grows from the composer's size to the chat's, its ground turns from
// cobalt to the chat's ink, and the header and the conversation fade in above the composer.
//
// The conversation runs on the estate's agent server (lcoleman0422/agent-protocol) through /api/agent, with
// assistant-ui's LangGraph runtime: a thread per visitor, the run streamed back over the LangGraph SDK's
// /threads/{id}/runs/stream. Until the server is connected (GET /api/agent says so), it runs on assistant-ui's local
// runtime against /api/ask, as before. Either way the instructions and notes stay on the server.
import React from "react";
import { AssistantRuntimeProvider, useAuiState, useLocalRuntime } from "@assistant-ui/react";
import { AskUI, KEY, OFFLINE, THREAD_KEY, lookingAt, read, write } from "./AskChat.jsx";
import "./ask-bridge.js";

// the agent server's runtime, with the LangGraph SDK: loaded only when Ask runs there
const AgentAsk = React.lazy(() => import("./AskAgent.jsx"));

// Ask's own endpoint, while the agent server isn't connected: the conversation and what the visitor is looking at.
function LocalAsk({ page, current }) {
  const ctx = React.useRef({ page, current });
  ctx.current = { page, current };
  const initialMessages = React.useMemo(() => {
    try {
      const t = JSON.parse(read(KEY) || "[]");
      return Array.isArray(t) ? t.slice(-12).filter((m) => m && typeof m.text === "string").map((m) => ({ role: m.role === "user" ? "user" : "assistant", content: m.text })) : [];
    } catch (e) { return []; }
  }, []);
  const adapter = React.useMemo(() => ({
    async run({ messages, abortSignal }) {
      const turns = messages.map((m) => ({ role: m.role, content: m.content.filter((p) => p.type === "text").map((p) => p.text).join("\n") }))
        .filter((m) => (m.role === "user" || m.role === "assistant") && m.content.trim()).slice(-8);
      const res = await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, signal: abortSignal,
        body: JSON.stringify({ messages: turns, looking: lookingAt(ctx.current.page, ctx.current.current) }) }).catch(() => null);
      const data = res ? await res.json().catch(() => null) : null;
      return { content: [{ type: "text", text: data && typeof data.answer === "string" && data.answer.trim() ? data.answer : OFFLINE }] };
    },
  }), []);
  const runtime = useLocalRuntime(adapter, { initialMessages });
  return <AssistantRuntimeProvider runtime={runtime}><KeepLocal /><AskUI page={page} current={current} /></AssistantRuntimeProvider>;
}

// The local conversation, kept in this tab as it changes.
function KeepLocal() {
  const messages = useAuiState((s) => s.thread.messages);
  React.useEffect(() => {
    const kept = messages.map((m) => ({ role: m.role, text: (m.content || []).filter((p) => p.type === "text").map((p) => p.text).join("\n") })).filter((m) => m.text);
    write(KEY, JSON.stringify(kept.slice(-12)));
  }, [messages]);
  return null;
}

/** @param {{ mode?: "landing" | "page", current?: string | null }} props */
export default function AskPalette({ mode = "page", current = null }) {
  const page = mode !== "landing";
  // the agent server, once /api/agent says Ask runs there; a kept thread it no longer has is dropped first
  const [agent, setAgent] = React.useState(null);
  React.useEffect(() => {
    let live = true;
    (async () => {
      const info = await fetch("/api/agent").then((r) => r.json()).catch(() => null);
      if (!info || !info.agent) { if (live) setAgent(null); return; }
      let threadId = read(THREAD_KEY) || undefined;
      if (threadId && !(await fetch("/api/agent/threads/" + threadId).then((r) => r.ok).catch(() => false))) { write(THREAD_KEY, null); threadId = undefined; }
      if (live) setAgent({ threadId });
    })();
    return () => { live = false; };
  }, []);
  return agent ? <React.Suspense fallback={<LocalAsk page={page} current={current} />}><AgentAsk page={page} current={current} threadId={agent.threadId} /></React.Suspense> : <LocalAsk page={page} current={current} />;
}

