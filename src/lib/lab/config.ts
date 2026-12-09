import { getSecret } from "astro:env/server";
import { agentServer } from "../agent-server";
import { positiveNumber as number } from "../settings";
import { DEFAULTS, Lab, type LabConfig } from "./lab";
import { AgentServerStore } from "./spend";

// The Lab's settings, read per request (like the TestFlight form's, so adding a secret switches a part on with no
// rebuild) and the one Lab a process keeps. Everything is optional: with nothing set the page still shows its recorded
// runs; live runs need the agent server (AGENT_SERVER_URL, AGENT_SERVER_KEY) and the Turnstile pair.
//
//   AGENT_SERVER_URL, AGENT_SERVER_KEY   the agent server and the résumé's platform key (lib/agent-server.ts)
//   AGENT_TENANT                         the key's tenant, the first label of the spend counter's store namespace; default resume-visitors
//   TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY   Cloudflare Turnstile (Secret live-resume); live runs are off without both
//   TURNSTILE_VERIFY_URL                 optional, for tests: a stub in place of Cloudflare's siteverify
//   LAB_ALLOWED_HOSTS                    hostnames a Turnstile token may have been solved on; default lcoleman.myliveresi.com
//   LAB_HAIKU_DAILY_USD                  Haiku's spend cap per UTC day; default 20
//   LAB_SUPER_SLOTS                      Super runs at once for the public; default 2 (the server has ten in all)
//   LAB_PAIRS_PER_DAY                    live pairs a day across everyone; default 300
//   LAB_TIMEOUT_SUPER_S                  wall-clock limit for a Super run; default 200
//   PROMETHEUS_URL                       Prometheus's API root for the serving numbers, e.g. http://prometheus.quantlay-ops.svc.cluster.local:9090/prom

// The global fetch, called as a plain function (the stores and the Lab keep it as a value).
const get: typeof fetch = (input, init) => fetch(input, init);

let built: { signature: string; lab: Lab } | null = null;

export function lab(): Lab | null {
  const server = agentServer();
  if (!server) return null;
  const tenant = getSecret("AGENT_TENANT")?.trim() || "resume-visitors";
  const siteKey = getSecret("TURNSTILE_SITE_KEY")?.trim(), secret = getSecret("TURNSTILE_SECRET_KEY")?.trim();
  const settings = {
    prometheusUrl: getSecret("PROMETHEUS_URL")?.trim() || null,
    hosts: (getSecret("LAB_ALLOWED_HOSTS") || "lcoleman.myliveresi.com").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean),
    daily: number("LAB_HAIKU_DAILY_USD", DEFAULTS.haikuDailyUsd),
    superSlots: number("LAB_SUPER_SLOTS", DEFAULTS.slots.super.max),
    pairsPerDay: number("LAB_PAIRS_PER_DAY", DEFAULTS.rate.globalDay),
    superTimeoutS: number("LAB_TIMEOUT_SUPER_S", DEFAULTS.timeoutMs.super / 1000),
  };
  const signature = JSON.stringify([server.url, server.key, tenant, siteKey, secret, getSecret("TURNSTILE_VERIFY_URL"), settings]);
  if (built?.signature === signature) return built.lab;

  const cfg: LabConfig = {
    server: { url: server.url, key: server.key, tenant },
    turnstile: siteKey && secret ? { siteKey, secret, verifyUrl: getSecret("TURNSTILE_VERIFY_URL")?.trim() || undefined } : null,
    allowedHosts: settings.hosts,
    prometheusUrl: settings.prometheusUrl,
    haikuDailyUsd: settings.daily,
    reserveUsd: DEFAULTS.reserveUsd,
    floorUsd: DEFAULTS.floorUsd,
    limits: { ...DEFAULTS.limits },
    timeoutMs: { haiku: DEFAULTS.timeoutMs.haiku, super: settings.superTimeoutS * 1000 },
    startMs: { ...DEFAULTS.startMs },
    slots: { haiku: { ...DEFAULTS.slots.haiku }, super: { max: settings.superSlots, queue: DEFAULTS.slots.super.queue } },
    queueWaitMs: DEFAULTS.queueWaitMs,
    rate: { ...DEFAULTS.rate, globalDay: settings.pairsPerDay },
    sessionTtlS: DEFAULTS.sessionTtlS,
  };
  const instance = new Lab(cfg, { fetch: get, now: Date.now, store: new AgentServerStore(get, cfg.server) });
  built = { signature, lab: instance };
  return instance;
}
