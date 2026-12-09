import { createPrivateKey, sign, type KeyObject } from "node:crypto";

// Just enough of the App Store Connect API to put a visitor on a TestFlight group: sign a token, find the tester by
// email, create them if they are new, and add them to the group(s). No dependencies, and nothing from Astro, so it can
// be run on its own. The config glue (secrets, which apps) is lib/testflight.ts.
//
// Auth is a short-lived ES256 JWT signed with the team's API key (Users and Access > Integrations > App Store Connect
// API): iss = the Issuer ID, kid = the Key ID, aud = appstoreconnect-v1, exp at most 20 minutes after iat.
// https://developer.apple.com/documentation/appstoreconnectapi/generating-tokens-for-api-requests
//
// Never log a tester's email, or Apple's `detail` text (it can repeat it): the result carries Apple's error `code` only.

export type AscConfig = {
  issuerId: string;
  keyId: string;
  /** The .p8 key: the PEM as downloaded (literal "\n" is fine, for an env file) or its PKCS#8 DER in base64. */
  privateKey: string;
  /** For pointing at a stub in tests. */
  baseUrl?: string;
};

export type InviteResult =
  | { ok: true }
  | { ok: false; status: number; code: "unauthorized" | "rate_limited" | "upstream" | "network"; apple?: string };

export type AscClient = { inviteTester(email: string, groupIds: string[]): Promise<InviteResult> };

const BASE = "https://api.appstoreconnect.apple.com";
const LIFETIME_S = 600; // Apple allows 20 minutes
const TIMEOUT_MS = 15_000;

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");

// The API key is an EC P-256 key; anything else can't sign for Apple.
export function parsePrivateKey(raw: string): KeyObject | null {
  const text = raw.trim();
  try {
    const key = text.includes("BEGIN")
      ? createPrivateKey(text.replace(/\\n/g, "\n"))
      : createPrivateKey({ key: Buffer.from(text, "base64"), format: "der", type: "pkcs8" });
    return key.asymmetricKeyType === "ec" && key.asymmetricKeyDetails?.namedCurve === "prime256v1" ? key : null;
  } catch {
    return null;
  }
}

// A JWS ES256 signature is the raw r||s (IEEE P1363), not the DER form Node signs with by default.
export function ascToken(issuerId: string, keyId: string, key: KeyObject, now = Math.floor(Date.now() / 1000)): string {
  const header = b64url(JSON.stringify({ alg: "ES256", kid: keyId, typ: "JWT" }));
  const claims = b64url(JSON.stringify({ iss: issuerId, iat: now, exp: now + LIFETIME_S, aud: "appstoreconnect-v1" }));
  const signature = sign("sha256", Buffer.from(`${header}.${claims}`), { key, dsaEncoding: "ieee-p1363" });
  return `${header}.${claims}.${b64url(signature)}`;
}

export function createAscClient(config: AscConfig, fetchImpl: typeof fetch = fetch): AscClient | null {
  const key = parsePrivateKey(config.privateKey);
  if (!key) return null;
  const base = (config.baseUrl || BASE).replace(/\/$/, "");

  let cached: { token: string; exp: number } | null = null;
  const token = () => {
    const now = Math.floor(Date.now() / 1000);
    if (!cached || cached.exp - now < 120) cached = { token: ascToken(config.issuerId, config.keyId, key, now), exp: now + LIFETIME_S };
    return cached.token;
  };

  type Reply = { status: number; body: any };
  const call = async (path: string, init: { method: string; body?: unknown }): Promise<Reply> => {
    const res = await fetchImpl(`${base}${path}`, {
      method: init.method,
      headers: { authorization: `Bearer ${token()}`, accept: "application/json", ...(init.body ? { "content-type": "application/json" } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = await res.json().catch(() => null);
    return { status: res.status, body };
  };

  const failure = (r: Reply): InviteResult => ({
    ok: false,
    status: r.status,
    code: r.status === 401 || r.status === 403 ? "unauthorized" : r.status === 429 ? "rate_limited" : "upstream",
    apple: typeof r.body?.errors?.[0]?.code === "string" ? r.body.errors[0].code : undefined,
  });

  const groups = (ids: string[]) => ids.map((id) => ({ type: "betaGroups", id }));

  // The tester's id if their email is already on the team's tester list.
  const find = async (email: string): Promise<{ id: string | null } | Reply> => {
    const r = await call(`/v1/betaTesters?filter[email]=${encodeURIComponent(email)}&limit=1`, { method: "GET" });
    if (r.status !== 200) return r;
    const id = r.body?.data?.[0]?.id;
    return { id: typeof id === "string" ? id : null };
  };

  const addToGroups = async (testerId: string, ids: string[]): Promise<InviteResult> => {
    const r = await call(`/v1/betaTesters/${encodeURIComponent(testerId)}/relationships/betaGroups`, { method: "POST", body: { data: groups(ids) } });
    // 409: already in the group, which is what was asked for.
    return r.status >= 200 && r.status < 300 || r.status === 409 ? { ok: true } : failure(r);
  };

  return {
    async inviteTester(email, groupIds) {
      try {
        const found = await find(email);
        if ("status" in found) return failure(found);
        if (found.id) return await addToGroups(found.id, groupIds);

        const created = await call("/v1/betaTesters", {
          method: "POST",
          body: { data: { type: "betaTesters", attributes: { email }, relationships: { betaGroups: { data: groups(groupIds) } } } },
        });
        if (created.status === 200 || created.status === 201) return { ok: true };
        if (created.status === 409) {
          // Added by someone between the lookup and now: find them again and add them to the groups.
          const again = await find(email);
          if (!("status" in again) && again.id) return await addToGroups(again.id, groupIds);
        }
        return failure(created);
      } catch {
        return { ok: false, status: 0, code: "network" };
      }
    },
  };
}
