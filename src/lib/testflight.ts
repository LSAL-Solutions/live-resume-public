import { getSecret } from "astro:env/server";
import { createAscClient, type AscClient } from "./app-store-connect";

// TestFlight access for visitors: the config the /testflight page and /api/testflight share. Everything comes from
// server secrets, read per request, so adding them switches the feature on with no rebuild; without them it is off, the
// page says so, and the landing's Field App cell stays "Private iOS app".
//
//   ASC_ISSUER_ID, ASC_KEY_ID, ASC_PRIVATE_KEY   the App Store Connect API key (see lib/app-store-connect.ts)
//   TESTFLIGHT_GROUP_<APP>                       the external TestFlight group's id for each app; an app with no group
//                                                set isn't offered
//   TESTFLIGHT_DAILY_LIMIT                       optional: invitations a day across everyone (default 50)
//   TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY     optional: Cloudflare Turnstile's bot check on the form, on when both are set

export type TestflightApp = { id: string; label: string; note: string };

// The apps on offer, in the order the form lists them. The notes are the portfolio's own words for each.
const APPS: (TestflightApp & { env: string })[] = [
  { id: "field-app", label: "Field App, demo build", env: "TESTFLIGHT_GROUP_FIELD_APP", note: "The crew app: onboarding, schedules, and an AI-checked QA photo that logs time." },
  { id: "axis-learning", label: "Axis Learning", env: "TESTFLIGHT_GROUP_AXIS_LEARNING", note: "A K–12 study guide each week, made from photos of real worksheets." },
  { id: "quantlay", label: "Quantlay, demo build", env: "TESTFLIGHT_GROUP_QUANTLAY", note: "NFL simulation and forecasting: 8,192 paths a game." },
];

export type TestflightConfig = {
  client: AscClient;
  /** The apps that have a group configured. */
  apps: (TestflightApp & { group: string })[];
};

let built: { signature: string; client: AscClient | null } | null = null;

// null when the feature is off: no usable API key, or no app with a group.
export function testflightConfig(): TestflightConfig | null {
  const issuerId = getSecret("ASC_ISSUER_ID");
  const keyId = getSecret("ASC_KEY_ID");
  const privateKey = getSecret("ASC_PRIVATE_KEY");
  if (!issuerId || !keyId || !privateKey) return null;

  const apps = APPS.flatMap(({ env, ...app }) => {
    const group = getSecret(env)?.trim();
    return group ? [{ ...app, group }] : [];
  });
  if (!apps.length) return null;

  const baseUrl = getSecret("ASC_API_BASE") || undefined;
  const signature = [issuerId, keyId, privateKey, baseUrl].join("|");
  if (built?.signature !== signature) {
    const client = createAscClient({ issuerId, keyId, privateKey, baseUrl });
    if (!client) console.error("testflight: ASC_PRIVATE_KEY is not an EC P-256 key (the .p8, as PEM or base64 DER)");
    built = { signature, client };
  }
  return built.client ? { client: built.client, apps } : null;
}

export const dailyLimit = () => Number(getSecret("TESTFLIGHT_DAILY_LIMIT")) || 50;

// ---- the bot check ------------------------------------------------------------------------------------------------

export function turnstile(): { siteKey: string; secret: string } | null {
  const siteKey = getSecret("TURNSTILE_SITE_KEY");
  const secret = getSecret("TURNSTILE_SECRET_KEY");
  return siteKey && secret ? { siteKey, secret } : null;
}

// Fails closed: a token Cloudflare doesn't confirm, or a check that can't be reached, doesn't pass.
export async function verifyTurnstile(secret: string, token: unknown, visitor: string): Promise<boolean> {
  if (typeof token !== "string" || !token || token.length > 2048) return false;
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: new URLSearchParams({ secret, response: token, remoteip: visitor }),
      signal: AbortSignal.timeout(8_000),
    });
    return (await res.json())?.success === true;
  } catch {
    return false;
  }
}

// ---- the form's input ---------------------------------------------------------------------------------------------

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export function cleanEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL.test(email) && !/[\u0000-\u001f<>(),;:"\\]/.test(email) ? email : null;
}
