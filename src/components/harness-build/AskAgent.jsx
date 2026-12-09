/** @jsxImportSource react */
// Ask on the estate's agent server (AskPalette.jsx loads this only once /api/agent says Ask runs there): assistant-ui's
// LangGraph runtime over the LangGraph SDK, through /api/agent. The proxy is guarded (src/lib/ask-guard.ts): every request goes
// through withSession (src/scripts/ask-session.ts), which has the visitor pass Cloudflare's bot check before the first one and
// again if the proxy says the session has ended. A limit's refusal shows here as the chat's OFFLINE line.
import React from "react";
import { AssistantRuntimeProvider } from "@assistant-ui/react";
import { useLangGraphRuntime } from "@assistant-ui/react-langgraph";
import { Client } from "@langchain/langgraph-sdk";
import { withSession } from "../../scripts/ask-session";
import { AskUI, THREAD_KEY, lookingAt, read, write } from "./AskChat.jsx";

export const agentClient = () => new Client({
  apiUrl: window.location.origin + "/api/agent",
  callerOptions: { fetch: (input, init) => withSession(() => fetch(input, init)) },
});

// The visitor's one conversation, as the runtime's thread list: the thread kept in this tab (the server keeps each
// visitor's threads their own), a new one made on the server when they first ask, and no titles.
const threadList = (client) => ({
  list: async () => { const id = read(THREAD_KEY); return { threads: id ? [{ status: "regular", remoteId: id, externalId: id }] : [] }; },
  fetch: async (id) => ({ status: "regular", remoteId: id, externalId: id }),
  initialize: async () => { const t = await client.threads.create(); write(THREAD_KEY, t.thread_id); return { remoteId: t.thread_id, externalId: t.thread_id }; },
  rename: async () => {}, archive: async () => {}, unarchive: async () => {}, updateCustom: async () => {},
  delete: async () => { write(THREAD_KEY, null); },
  generateTitle: async () => new ReadableStream({ start(c) { c.close(); } }),
});

// The agent server: a thread per visitor, kept across reloads in this tab; each question a streamed run of Ask.
export default function AgentAsk({ page, current, threadId }) {
  const client = React.useMemo(agentClient, []);
  const threads = React.useMemo(() => threadList(client), [client]);
  const ctx = React.useRef({ page, current });
  ctx.current = { page, current };
  const runtime = useLangGraphRuntime({
    initialThreadId: threadId, // the kept thread, which the thread list below knows
    unstable_threadListAdapter: threads,
    unstable_allowCancellation: true,
    load: async (id) => { const t = await client.threads.get(id); return { messages: (t.values && t.values.messages) || [] }; },
    stream: async function* (messages, { initialize, abortSignal }) {
      const { externalId } = await initialize();
      yield* client.runs.stream(externalId, "ask", {
        input: { messages }, streamMode: ["messages-tuple", "values"], signal: abortSignal,
        context: { looking: lookingAt(ctx.current.page, ctx.current.current) },
      });
    },
  });
  return <AssistantRuntimeProvider runtime={runtime}><AskUI page={page} current={current} /></AssistantRuntimeProvider>;
}

