import type { APIRoute } from "astro";
import recorded from "../../data/lab-recorded.json";

export const prerender = true;

// The Lab's recorded runs, as a static file the page fetches (and preloads): real runs of the two arms with their original
// timings, captured with scripts/lab_capture.py and built by scripts/lab-record.mts. Part of the site's image, so replay
// works when the agent server doesn't.
export const GET: APIRoute = () => Response.json(recorded, { headers: { "cache-control": "public, max-age=300" } });
