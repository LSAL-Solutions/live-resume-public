import type { APIRoute } from "astro";
import { visitorOf } from "../../../lib/limits";
import { lab } from "../../../lib/lab/config";

export const prerender = false;

// One question on the Lab's two arms, as an event stream (lib/lab/lab.ts). The body is {question} and nothing else: the
// agents are the server's choice (resume-ask-eval-haiku and resume-ask-eval-super), never the visitor's.
export const POST: APIRoute = ({ request, clientAddress }) => {
  const l = lab();
  if (!l) return Response.json({ code: "not_configured", message: "Live runs are off right now. The recorded runs still work." }, { status: 503, headers: { "cache-control": "no-store" } });
  return l.run(request, visitorOf(request, clientAddress));
};
