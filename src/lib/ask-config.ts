import { getSecret } from "astro:env/server";
import { agentServer } from "./agent-server";
import { AskGuard, DEFAULTS, type AskConfig } from "./ask-guard";
import { positiveNumber as number } from "./settings";

// Ask's chat guard's settings (lib/ask-guard.ts), read per request like the Lab's (lib/lab/config.ts), so adding a secret
// changes a limit with no rebuild, and the one guard a process keeps (its counters live in it). Everything is optional: the
// guard needs the agent server's key (AGENT_SERVER_KEY, lib/agent-server.ts) and the Turnstile pair; without the pair Ask
// stays off the agent server (see ask-guard.ts).
//
//   TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY   Cloudflare Turnstile, the Lab's pair (Secret live-resume); the chat's widget has action `ask`
//   TURNSTILE_VERIFY_URL                 optional, for tests: a stub in place of Cloudflare's siteverify
//   ASK_ALLOWED_HOSTS                    hostnames a Turnstile token may have been solved on; default lcoleman.myliveresi.com
//   ASK_SESSION_MIN                      minutes a session lasts; default 60
//   ASK_SESSION_RUNS                     questions per session; default 20
//   ASK_THREAD_RUNS                      questions per conversation; default 12
//   ASK_ADDRESS_BURST, ASK_ADDRESS_DAY   questions per address in 10 minutes (10) and per UTC day (60)
//   ASK_ADDRESS_THREADS                  new conversations per address per hour; default 10
//   ASK_ADDRESS_READS                    thread reads per address in 10 minutes; default 60
//   ASK_ADDRESS_SESSIONS                 session starts per address in 10 minutes; default 6
//   ASK_RUNS_PER_DAY                     questions a UTC day across everyone; default 1500
//   ASK_DAILY_USD, ASK_USD_PER_RUN       the day's estimated spend cap (5) and what one run counts toward it (0.004)
//   ASK_SLOTS, ASK_QUEUE, ASK_QUEUE_WAIT_S   runs at once (6), runs that may wait for a slot (6), and for how long (20 s)
//   ASK_RUN_MAX_S                        the longest a run may hold its slot; default 300
let built: { signature: string; guard: AskGuard } | null = null;

export function askGuard(): AskGuard | null {
  const server = agentServer();
  if (!server) return null;
  const d = DEFAULTS.limits;
  const siteKey = getSecret("TURNSTILE_SITE_KEY")?.trim(), secret = getSecret("TURNSTILE_SECRET_KEY")?.trim();
  const cfg: AskConfig = {
    key: server.key,
    turnstile: siteKey && secret ? { siteKey, secret, verifyUrl: getSecret("TURNSTILE_VERIFY_URL")?.trim() || undefined } : null,
    allowedHosts: (getSecret("ASK_ALLOWED_HOSTS") || "lcoleman.myliveresi.com").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean),
    sessionTtlS: number("ASK_SESSION_MIN", DEFAULTS.sessionTtlS / 60) * 60,
    limits: {
      sessionRuns: number("ASK_SESSION_RUNS", d.sessionRuns),
      threadRuns: number("ASK_THREAD_RUNS", d.threadRuns),
      addressBurst: number("ASK_ADDRESS_BURST", d.addressBurst),
      addressDay: number("ASK_ADDRESS_DAY", d.addressDay),
      addressThreads: number("ASK_ADDRESS_THREADS", d.addressThreads),
      addressReads: number("ASK_ADDRESS_READS", d.addressReads),
      addressSessions: number("ASK_ADDRESS_SESSIONS", d.addressSessions),
      globalDay: number("ASK_RUNS_PER_DAY", d.globalDay),
      dailyUsd: number("ASK_DAILY_USD", d.dailyUsd),
      usdPerRun: number("ASK_USD_PER_RUN", d.usdPerRun),
      slots: number("ASK_SLOTS", d.slots),
      queue: number("ASK_QUEUE", d.queue),
      queueWaitMs: number("ASK_QUEUE_WAIT_S", d.queueWaitMs / 1000) * 1000,
      holdMs: number("ASK_RUN_MAX_S", d.holdMs / 1000) * 1000,
    },
  };
  const signature = JSON.stringify(cfg);
  if (built?.signature === signature) return built.guard;
  const guard = new AskGuard(cfg, { fetch: (input, init) => fetch(input, init), now: Date.now });
  built = { signature, guard };
  return guard;
}
