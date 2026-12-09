import type { APIRoute } from "astro";
import { visitorOf } from "../../../lib/limits";
import { lab } from "../../../lib/lab/config";

export const prerender = false;

// Super's serving numbers from Prometheus: a fixed list of queries run on the server (lib/lab/sparks.ts), never a query
// the browser sends.
export const GET: APIRoute = ({ request, clientAddress }) => {
  const l = lab();
  if (!l) return Response.json({ code: "not_configured", message: "Serving numbers are off right now." }, { status: 503, headers: { "cache-control": "no-store" } });
  return l.sparksReport(request, visitorOf(request, clientAddress));
};
