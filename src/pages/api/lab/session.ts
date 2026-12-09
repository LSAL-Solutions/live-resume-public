import type { APIRoute } from "astro";
import { visitorOf } from "../../../lib/limits";
import { lab } from "../../../lib/lab/config";

export const prerender = false;

// A Turnstile token in, a session cookie out (lib/lab/lab.ts). Verified with Cloudflare on every call.
export const POST: APIRoute = ({ request, clientAddress }) => {
  const l = lab();
  if (!l) return Response.json({ code: "not_configured", message: "Live runs are off right now. The recorded runs still work." }, { status: 503, headers: { "cache-control": "no-store" } });
  return l.startSession(request, visitorOf(request, clientAddress));
};
