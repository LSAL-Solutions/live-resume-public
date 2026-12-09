import type { APIRoute } from "astro";
import { ASK_SYSTEM, LOOKING } from "../../lib/ask-notes";
import { BUSY, OFFLINE } from "../../lib/ask-run";
import { complete, type Message } from "../../lib/gateway";
import { limiter, visitorOf } from "../../lib/limits";

export const prerender = false;

// Ask (components/harness-build/AskPalette.jsx, through ask-bridge.js): the conversation so far, at most its last eight
// turns, and which part of the site the visitor is looking at. The instructions and notes are the server's own
// (lib/ask-notes.ts); the answer comes from the harness's model gateway on the chat lane (lib/gateway.ts).
const MAX_TURNS = 8;
const MAX_CHARS = 500;
const allowed = limiter(8, 10 * 60_000);

// BUSY and OFFLINE, what it says when it is busy or can't reach the model, are lib/ask-run.ts's, so the landing's chat says the same.

function conversation(value: unknown): Message[] | null {
  if (!Array.isArray(value)) return null;
  const turns = value.slice(-MAX_TURNS).filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim());
  while (turns.length && turns[0].role !== "user") turns.shift();
  if (!turns.length || turns[turns.length - 1].role !== "user") return null;
  return turns.map((m) => ({ role: m.role, content: String(m.content).trim().slice(0, MAX_CHARS) }));
}

export const POST: APIRoute = async ({ request, clientAddress }) => {
  const body = await request.json().catch(() => null);
  const turns = conversation(body?.messages);
  if (!turns) return Response.json({ error: "Missing question" }, { status: 400 });
  const looking = typeof body?.looking === "string" && LOOKING.includes(body.looking) ? body.looking : LOOKING[0];

  if (!allowed(visitorOf(request, clientAddress))) return Response.json({ answer: BUSY, error: "rate_limited" }, { status: 429 });

  const system = ASK_SYSTEM + "\n\nThe visitor is looking at " + looking + ".";
  const result = await complete("ask", [{ role: "system", content: system }, ...turns], { maxTokens: 320 });
  if (result.ok) return Response.json({ answer: result.text });
  if (result.status === 429) return Response.json({ answer: BUSY, error: result.code }, { status: 429 });
  return Response.json({ answer: OFFLINE, error: result.code }, { status: result.code === "not_configured" ? 503 : 502 });
};
