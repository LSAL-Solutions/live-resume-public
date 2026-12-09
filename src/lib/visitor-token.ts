import { createHmac, createPrivateKey, randomUUID, sign, type KeyObject } from "node:crypto";
import { getSecret } from "astro:env/server";

// The estate console's visitor view trusts a visitor only through a token the résumé's server signs: an Ed25519
// JWT (EdDSA) that the ops service checks with the public key alone, so the console can check tokens but never
// mint them. The private key is ESTATE_TOKEN_KEY (base64 PKCS#8 DER), from Secret live-resume
// (kv/personal/prod/live-resume; managed by quantlay-infra platform/estate-visitor/keys.py, which also holds the
// public half the ops service checks with). The browser never sees a token.
const LIFETIME_S = 600;

let key: KeyObject | null | undefined;
function privateKey(): KeyObject | null {
  if (key !== undefined) return key;
  const raw = getSecret("ESTATE_TOKEN_KEY");
  try {
    key = raw ? createPrivateKey({ key: Buffer.from(raw, "base64"), format: "der", type: "pkcs8" }) : null;
  } catch {
    console.error("visitor token: ESTATE_TOKEN_KEY does not decode");
    key = null;
  }
  if (key && key.asymmetricKeyType !== "ed25519") key = null;
  return key;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");

// The visitor, as the console sees them: a keyed hash of where they come from, never the address itself.
export function visitorSub(visitor: string): string {
  const k = privateKey();
  const mac = createHmac("sha256", k ? k.export({ format: "der", type: "pkcs8" }) : "none").update(`visitor:${visitor}`).digest("hex");
  return `visitor:${mac.slice(0, 16)}`;
}

// A read-only token for one visitor, valid for ten minutes; null when no key is configured.
export function visitorToken(visitor: string, now = Math.floor(Date.now() / 1000)): string | null {
  const k = privateKey();
  if (!k) return null;
  const header = b64url(JSON.stringify({ alg: "EdDSA", typ: "JWT", kid: "live-resume-1" }));
  const claims = b64url(JSON.stringify({
    iss: "live-resume", aud: "estate-visitor", sub: visitorSub(visitor), scope: "read",
    iat: now, exp: now + LIFETIME_S, jti: randomUUID(),
  }));
  const signature = sign(null, Buffer.from(`${header}.${claims}`), k);
  return `${header}.${claims}.${b64url(signature)}`;
}
