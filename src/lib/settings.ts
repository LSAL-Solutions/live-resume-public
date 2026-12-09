import { getSecret } from "astro:env/server";

// A setting that is a positive number, read per request from the Deployment's environment (the Secret `live-resume`, or
// .env on the dev server), or `fallback` when it is unset or is not one. The Lab's settings (lib/lab/config.ts) and Ask's
// (lib/ask-config.ts) are read this way, so adding a secret changes a limit with no rebuild.
export const positiveNumber = (name: string, fallback: number): number => {
  const n = Number(getSecret(name));
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
