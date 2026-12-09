import { getSecret } from "astro:env/server";

// The harness's model gateway (agent-harness docs/MODEL_GATEWAY.md): one OpenAI-compatible endpoint, queued with
// every other platform at the résumé's profile `live-resume` (priority 3; Omni and Lightning; 4 requests at
// once, two per lane; 1,024 completion tokens; 20-second queue). Server-side only: the address and the key never
// reach the browser.
//   HARNESS_GATEWAY_KEY  the live-resume platform key; in the cluster, from Secret live-resume (envFrom)
//   HARNESS_GATEWAY_URL  optional, default the in-cluster gateway (on the host: a port-forward, see .env.example)
//   HARNESS_ASK_MODEL    optional, Ask's model: nemotron-3-nano-omni (default)
//   HARNESS_DEMO_MODEL   optional, the harness page's live demo: nemotron-3.5-lightning (default)
const GATEWAY = "http://agent-service.agent-harness.svc.cluster.local:2025/v1";
const TIMEOUT_MS = 60_000;

// Each caller names its lane, and the lane names its model. `ask` is conversation, on the chat lane (Omni, as the
// Desk's chat). `demo` is the harness page's live demo, on Lightning: it's faster.
export type Lane = "ask" | "demo";
const LANES: Record<Lane, { env: string; model: string }> = {
  ask: { env: "HARNESS_ASK_MODEL", model: "nemotron-3-nano-omni" },
  demo: { env: "HARNESS_DEMO_MODEL", model: "nemotron-3.5-lightning" },
};

export type Message = { role: "system" | "user" | "assistant"; content: string };
// A refusal carries the gateway's status and error code (agent-harness docs/MODEL_GATEWAY.md, Errors), or one of
// the résumé's own: not_configured (no key), unreachable, empty.
export type Completion = { ok: true; text: string } | { ok: false; status: number; code: string };

export async function complete(lane: Lane, messages: Message[], opts: { maxTokens: number; temperature?: number }): Promise<Completion> {
  const key = getSecret("HARNESS_GATEWAY_KEY");
  if (!key) return { ok: false, status: 503, code: "not_configured" };
  const url = (getSecret("HARNESS_GATEWAY_URL") || GATEWAY).replace(/\/$/, "");
  const { env, model } = LANES[lane];

  let res: Response;
  try {
    res = await fetch(`${url}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: getSecret(env) || model,
        messages,
        max_tokens: opts.maxTokens,
        temperature: opts.temperature ?? 0.2,
        // Omni reasons by default; with thinking on, the 1,024-token cap would go to the reasoning.
        chat_template_kwargs: { enable_thinking: false },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    console.error(`gateway ${lane}: unreachable`, (err as Error).name);
    return { ok: false, status: 502, code: "unreachable" };
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const code = data?.error?.code ?? String(res.status);
    console.error(`gateway ${lane}: answered`, res.status, code);
    return { ok: false, status: res.status, code };
  }
  const text = String(data?.choices?.[0]?.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  return text ? { ok: true, text } : { ok: false, status: 502, code: "empty" };
}
