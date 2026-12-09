import type { APIRoute } from "astro";
import { visitorOf } from "../../../lib/limits";
import { lab } from "../../../lib/lab/config";

export const prerender = false;

// The Lab's status (lib/lab/lab.ts): whether live runs are on, the Turnstile site key, Haiku's budget state and this
// visitor's session. The Lab page asks it on load; nothing here is secret.
export const GET: APIRoute = ({ request, clientAddress }) => {
  const l = lab();
  if (!l) return Response.json({ live: false, turnstile: null, max_chars: 500 }, { headers: { "cache-control": "no-store" } });
  return l.status(request, visitorOf(request, clientAddress));
};
