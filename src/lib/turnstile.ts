// Cloudflare Turnstile's server side, for the guards that sell a session for a pass (the Lab's, lib/lab/lab.ts, and Ask's,
// lib/ask-guard.ts). Pure of Astro: the fetch is a parameter, so the tests can stub Cloudflare.
export const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** Cloudflare's siteverify: the token must pass, come from the widget that asked for `action` and from one of `hosts`.
 *  Fails closed: a token it doesn't confirm, or a check that can't be reached, doesn't pass. */
export async function verifyTurnstile(
  fetcher: typeof fetch,
  o: { secret: string; token: unknown; ip: string; action: string; hosts: string[]; url?: string },
): Promise<boolean> {
  if (typeof o.token !== "string" || !o.token || o.token.length > 2048) return false;
  try {
    const res = await fetcher(o.url ?? SITEVERIFY, {
      method: "POST", body: new URLSearchParams({ secret: o.secret, response: o.token, remoteip: o.ip }), signal: AbortSignal.timeout(8_000),
    });
    const answer = (await res.json()) as { success?: boolean; action?: string; hostname?: string };
    return answer?.success === true && answer.action === o.action && !!answer.hostname && o.hosts.includes(answer.hostname);
  } catch {
    return false;
  }
}
