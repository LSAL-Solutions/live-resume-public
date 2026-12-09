import { createHmac } from "node:crypto";
import { getSecret } from "astro:env/server";
import { cleanTraceBase } from "./ask-run";

// The estate's agent server (lcoleman0422/agent-protocol, server/ap_server): Agent Protocol and the LangGraph SDK's
// thread runs, over the harness's agents. The résumé is a platform on it, named by its Bearer key, and every request
// names the visitor it is for (X-Visitor-Id), so the server keeps each visitor's threads their own. Ask's chat talks to
// it through /api/agent (pages/api/agent/[...path].ts); the key never reaches the browser.
//   AGENT_SERVER_URL  the server: in the cluster once it is deployed; on the host, its port (http://127.0.0.1:2026)
//   AGENT_SERVER_KEY  the résumé's platform key (the server's APS_PLATFORM_KEYS lists its SHA-256, platform "resume")
//   AGENT_ASK_ID      the agent Ask runs; default "resume-ask"
//   LANGFUSE_TRACES_URL  optional: where the agent server's traces can be opened, e.g. https://langfuse.ctechgrp.com/project/<id>/traces.
//                     Not a secret: GET /api/agent hands it to the landing's chat, which links each answer to its run's trace
//                     (the base and the trace id). Unset, the chat shows no link.
// Until both are set, Ask answers through /api/ask instead (the chat asks /api/agent first).
export type AgentServer = { url: string; key: string; ask: string };

export function agentServer(): AgentServer | null {
  const url = getSecret("AGENT_SERVER_URL"), key = getSecret("AGENT_SERVER_KEY");
  if (!url || !key) return null;
  return { url: url.replace(/\/+$/, ""), key, ask: getSecret("AGENT_ASK_ID") || "resume-ask" };
}

// The traces' base URL as the page may be given it (a plain http(s) address), or null when it is unset or isn't one.
export const traceBase = (): string | null => cleanTraceBase(getSecret("LANGFUSE_TRACES_URL"));

// The visitor as the agent server sees them: a keyed hash of where they come from (limits.ts), never the address.
export function agentVisitor(server: AgentServer, visitor: string): string {
  return createHmac("sha256", server.key).update(`ask-visitor:${visitor}`).digest("hex").slice(0, 16);
}
