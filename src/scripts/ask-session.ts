// What a browser needs to talk to Ask's proxy (pages/api/agent/[...path].ts) now that it asks for a session: whether Ask runs
// on the agent server here, and the session a Turnstile pass buys (lib/ask-guard.ts). The landing's drawer (scripts/ask.ts) and
// /build's Ask (components/harness-build/AskAgent.jsx) share it.
//
// The page asks GET /api/agent when the chat opens. If it has no session, the visitor passes Turnstile there and then, so that
// a person never waits on it when they send their first question; the token goes to POST /api/agent/session, which sets the
// session cookie (HttpOnly: this code never sees it, it only remembers when it ends). A request the proxy refuses for want of
// a session (the cookie ended, or the visitor's address changed) passes the check once more and is sent again.
import { SESSION_REQUIRED, cleanTraceBase } from "../lib/ask-run";
import { turnstileSolver } from "./turnstile-widget";

export type AgentInfo = { agent: boolean; traces: string | null; turnstile: { site_key: string } | null };

/** A failure the visitor can be told in a sentence: the bot check couldn't be passed. */
export class SessionError extends Error {}

const OFF: AgentInfo = { agent: false, traces: null, turnstile: null };
// A session that has less than this left is renewed before the next question, so it doesn't end under it.
const MARGIN_MS = 30_000;

let info: Promise<AgentInfo> | null = null;
let sessionUntil = 0; // when the session this tab holds ends (ms since the epoch); 0 when it has none

/** Whether Ask runs on the agent server here, its trace base, and the Turnstile site key: asked once, and again if it could not be had. */
export function agentInfo(): Promise<AgentInfo> {
  info ??= fetch("/api/agent", { headers: { accept: "application/json" } })
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
    .then((body: { agent?: unknown; traces?: unknown; turnstile?: { site_key?: unknown } | null; session?: { expires_at?: unknown } | null } | null): AgentInfo => {
      const expires = body?.session?.expires_at;
      if (typeof expires === "number") sessionUntil = expires * 1000; // the cookie a reload finds still good
      const key = body?.turnstile?.site_key;
      return { agent: body?.agent === true, traces: cleanTraceBase(body?.traces), turnstile: typeof key === "string" && key ? { site_key: key } : null };
    })
    .catch(() => { info = null; return OFF; });
  return info;
}

// The widget's home: the drawer's container when the page has one, otherwise a corner of the screen (for a page that has none,
// where a challenge that needs the visitor still has to show).
function container(): HTMLElement {
  const found = document.querySelector<HTMLElement>("[data-ask-turnstile]");
  if (found) return found;
  const corner = document.createElement("div");
  corner.setAttribute("data-ask-turnstile", "");
  corner.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483000";
  document.body.append(corner);
  return corner;
}
const solve = turnstileSolver(container, "ask");

let starting: Promise<void> | null = null;

async function start(): Promise<void> {
  const { turnstile } = await agentInfo();
  if (!turnstile) throw new SessionError("Ask isn't switched on here.");
  let token: string;
  try {
    token = await solve(turnstile.site_key);
  } catch (e) {
    throw new SessionError((e as Error).message || "The bot check failed. Try again.");
  }
  const res = await fetch("/api/agent/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ "cf-turnstile-response": token }) })
    .catch(() => null);
  const body = (res ? await res.json().catch(() => null) : null) as { expires_at?: unknown; message?: unknown } | null;
  if (!res?.ok || typeof body?.expires_at !== "number") {
    throw new SessionError(typeof body?.message === "string" && body.message ? body.message : "I couldn’t confirm you’re a person. Try again.");
  }
  sessionUntil = body.expires_at * 1000;
}

/** A session this tab can use: the one it has if it has time left, otherwise a new one (the Turnstile pass), once however many ask.
 *  `renew` passes the check again though the session looks good (the proxy has said it isn't). Rejects with a SessionError. */
export function ensureSession(renew = false): Promise<void> {
  if (!renew && sessionUntil > Date.now() + MARGIN_MS) return Promise.resolve();
  return (starting ??= start().finally(() => { starting = null; }));
}

/** Send a request that needs the session: after making sure there is one, and once more after a new one if the proxy says it has none. */
export async function withSession(send: () => Promise<Response>): Promise<Response> {
  await ensureSession();
  const res = await send();
  if (res.status !== 401) return res;
  const body = (await res.clone().json().catch(() => null)) as { code?: unknown } | null;
  if (body?.code !== SESSION_REQUIRED) return res;
  await ensureSession(true);
  return send();
}
