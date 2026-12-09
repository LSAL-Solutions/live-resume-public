import type { APIRoute } from "astro";
import data from "../data/evidence.json";

// The numbers the Evals section shows, as the agent harness's scripts/evidence.py wrote them (its publication view: what may be
// shown, and what it withheld with the reason). Built into the page's files ahead of time, like the prerendered pages; the page
// links here from each row that has a number.
export const prerender = true;

export const GET: APIRoute = () =>
  new Response(JSON.stringify(data), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=300" } });
