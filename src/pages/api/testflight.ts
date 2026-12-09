import type { APIRoute } from "astro";
import { createHash } from "node:crypto";
import { limiter, visitorOf } from "../../lib/limits";
import { cleanEmail, dailyLimit, testflightConfig, turnstile, verifyTurnstile } from "../../lib/testflight";

export const prerender = false;

// TestFlight access for visitors (the /testflight page; lib/testflight.ts has the config).
//   GET   whether it is on, and which apps: {enabled, apps: [{id, label}]}. No secrets; the landing uses it to turn the
//         Field App cell into the request link.
//   POST  {email, apps: [id], hp?, cf-turnstile-response?}: add the email to each app's external TestFlight group.
//
// An open form can spend the team's tester slots and send Apple's invitation emails in the owner's name, so everything
// cheap comes before the call to Apple: same-origin, the honeypot, a limit per visitor, the bot check when it is on, a
// limit per address (a repeat or someone else's address gets the same "done", without a call), and a daily cap across
// everyone. The address is never stored or logged; the limits keep a hash of it in memory for a day.
const DAY = 24 * 60 * 60_000;
const perVisitor = limiter(3, 10 * 60_000);

// The last two limits count invitations that went through, not attempts: when Apple's call fails, the visitor's retry
// must reach Apple again, not be waved through as a repeat.
function tally(windowMs: number) {
  const seen = new Map<string, number[]>();
  const recent = (key: string, now = Date.now()) => (seen.get(key) ?? []).filter((t) => now - t < windowMs);
  return {
    count: (key: string) => recent(key).length,
    add: (key: string) => {
      if (seen.size > 5_000) seen.clear();
      seen.set(key, [...recent(key), Date.now()]);
    },
  };
}
const invitedEmail = tally(DAY);
const invitedToday = tally(DAY);

const reply = (status: number, body: Record<string, unknown>, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });

export const GET: APIRoute = () => {
  const config = testflightConfig();
  return Response.json(
    { enabled: !!config, apps: (config?.apps ?? []).map(({ id, label }) => ({ id, label })) },
    { headers: { "cache-control": "public, max-age=60" } },
  );
};

export const POST: APIRoute = async ({ request, clientAddress, url }) => {
  // A browser sends Origin on a cross-site POST: it has to be this site.
  const origin = request.headers.get("origin");
  if (origin && new URL(origin, "http://x").host !== (request.headers.get("host") ?? url.host)) return reply(403, { error: "forbidden" });

  const config = testflightConfig();
  if (!config) return reply(503, { error: "not_configured", message: "TestFlight access isn't open right now." });

  if (Number(request.headers.get("content-length") ?? 0) > 4096) return reply(413, { error: "too_large" });
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return reply(400, { error: "bad_request", message: "That didn't come through. Try again." });

  // The honeypot: a real visitor never sees this field. A bot that fills it is told it worked.
  if (typeof body.hp === "string" && body.hp) return reply(200, { ok: true });

  const visitor = visitorOf(request, clientAddress);
  if (!perVisitor(visitor)) return reply(429, { error: "rate_limited", message: "That's enough for now. Try again in a few minutes, or email me." });

  const email = cleanEmail(body.email);
  if (!email) return reply(400, { error: "invalid_email", message: "That doesn't look like an email address." });
  const wanted = Array.isArray(body.apps) ? [...new Set(body.apps.filter((a: unknown): a is string => typeof a === "string"))] : [];
  const chosen = config.apps.filter((app) => wanted.includes(app.id));
  if (!chosen.length) return reply(400, { error: "no_app", message: "Pick at least one app." });

  const check = turnstile();
  if (check && !(await verifyTurnstile(check.secret, body["cf-turnstile-response"], visitor))) {
    return reply(400, { error: "bot_check", message: "I couldn't confirm you're a person. Try the check again." });
  }

  // The same answer whether or not Apple was called, so the form can't be used to find out who is a tester.
  const key = createHash("sha256").update(email).digest("hex").slice(0, 24);
  if (invitedEmail.count(key) >= 2) return reply(200, { ok: true });

  if (invitedToday.count("all") >= dailyLimit()) return reply(429, { error: "busy", message: "A lot of people asked today. Email me and I'll add you by hand." });

  const result = await config.client.inviteTester(email, chosen.map((app) => app.group));
  if (result.ok) {
    invitedEmail.add(key);
    invitedToday.add("all");
    return reply(200, { ok: true });
  }
  console.error("testflight: App Store Connect", result.status, result.code, result.apple ?? "");
  return reply(502, { error: result.code, message: "That didn't work on my side. Email me and I'll add you by hand." });
};
