import type { APIRoute } from "astro";
import { getSecret } from "astro:env/server";
import { limiter, visitorOf } from "../../lib/limits";
import { visitorToken } from "../../lib/visitor-token";

export const prerender = false;

// The estate console's read-only visitor view, served from the résumé's own origin. Cloudflare Access keeps
// estate.quantlay.world owner-only (no bypass); visitors reach the visitor view only through here, over the
// cluster network, and every request carries a visitor token this server signs (lib/visitor-token.ts):
//   /console/*      → the visitor build   (ESTATE_VISITOR_URL, default the console's /visit/)
//   /console/api/*  → the visitor API     (ESTATE_VISITOR_API, default the ops service's /visit/api/)
// Reads only: anything but GET and HEAD is refused here, and the ops service refuses writes for visitor tokens too.
// The console's visitor port: it serves only /visit/ and /visit/api/, never the owner's routes (quantlay-infra#58).
const VIEW = "http://estate-console.quantlay-ops.svc.cluster.local:8081/visit/";
const API = "http://estate-console.quantlay-ops.svc.cluster.local:8081/visit/api/";
const TIMEOUT_MS = 20_000;
const apiAllowed = limiter(600, 10 * 60_000);

// Request headers worth passing on; everything else (cookies, Cloudflare's own, the visitor's address) stays here.
const PASS_IN = ["accept", "accept-language", "if-none-match", "if-modified-since"];
// Response headers the browser needs; the body arrives decoded, so its encoding and length are not passed on.
const PASS_OUT = ["content-type", "cache-control", "etag", "last-modified", "content-security-policy", "x-content-type-options", "referrer-policy", "permissions-policy"];

const refuse = (status: number, text: string) => new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

const handle: APIRoute = async ({ params, request, clientAddress, url }) => {
  if (request.method !== "GET" && request.method !== "HEAD") return refuse(405, "The visitor view is read-only.");
  // The visitor build's base is /console/: the bare path gets the slash, so its relative assets resolve.
  if (url.pathname === "/console") return new Response(null, { status: 308, headers: { location: `/console/${url.search}` } });
  const path = params.path ?? "";
  if (path.split("/").some((part) => part === ".." || part === ".")) return refuse(400, "Not a path the visitor view serves.");
  const visitor = visitorOf(request, clientAddress);
  const api = path === "api" || path.startsWith("api/");
  if (api && !apiAllowed(visitor)) return refuse(429, "That's enough for now; try again in a few minutes.");
  const token = visitorToken(visitor);
  if (!token) return refuse(503, "The estate console's visitor view isn't connected here.");

  const base = api ? getSecret("ESTATE_VISITOR_API") || API : getSecret("ESTATE_VISITOR_URL") || VIEW;
  const target = new URL((api ? path.slice(4) : path) + url.search, base.endsWith("/") ? base : `${base}/`);
  const headers = new Headers({ Authorization: `Bearer ${token}` });
  for (const h of PASS_IN) {
    const v = request.headers.get(h);
    if (v) headers.set(h, v);
  }
  let res: Response;
  try {
    res = await fetch(target, { method: request.method, headers, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    console.error("console proxy: unreachable", (err as Error).name);
    return refuse(502, "The estate console isn't reachable right now.");
  }
  const out = new Headers();
  for (const h of PASS_OUT) {
    const v = res.headers.get(h);
    if (v) out.set(h, v);
  }
  // Nothing from the visitor view may be framed by another site, whatever the upstream sent.
  if (!out.has("content-security-policy")) out.set("content-security-policy", "frame-ancestors 'self'");
  if (res.status >= 300 && res.status < 400) return refuse(502, "The estate console answered with a redirect.");
  return new Response(request.method === "HEAD" ? null : res.body, { status: res.status, headers: out });
};

export const GET = handle;
export const HEAD = handle;
export const ALL: APIRoute = () => refuse(405, "The visitor view is read-only.");
