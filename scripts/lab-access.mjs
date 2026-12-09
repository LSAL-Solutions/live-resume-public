// Lets a Playwright browser context through Cloudflare Access to the lab sites and the estate console, using the
// service token from scripts/cf-access-checks.py. The headers go only to those hosts, never to other origins.
//
//   import { withLabAccess } from "./scripts/lab-access.mjs";
//   await withLabAccess(context);
import { readFileSync } from "node:fs";
import { homedir } from "node:os";

const HOSTS = ["lab.quantlay.world", "lab.axis-learning.app", "estate.quantlay.world"];

export function labAccessHeaders(path = `${homedir()}/.env/cloudflare-access-checks.env`) {
  const env = Object.fromEntries(
    readFileSync(path, "utf8")
      .split("\n")
      .filter((line) => line.includes("=") && !line.startsWith("#"))
      .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1).trim()]),
  );
  return { "CF-Access-Client-Id": env.CF_ACCESS_CLIENT_ID, "CF-Access-Client-Secret": env.CF_ACCESS_CLIENT_SECRET };
}

export async function withLabAccess(context) {
  const headers = labAccessHeaders();
  for (const host of HOSTS) {
    await context.route(`https://${host}/**`, (route) => route.continue({ headers: { ...route.request().headers(), ...headers } }));
  }
}
