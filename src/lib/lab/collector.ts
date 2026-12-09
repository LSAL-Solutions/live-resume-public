// One run on the agent server, read from its event stream (LangGraph's `values` and `messages-tuple` modes) into what the
// Lab shows: the answer as it streams, the retrieval block, the tool calls, each model call's tokens, the timings and the
// dollars. Pure and clock-free (the caller says when each event arrived), so the server route, its tests and the capture
// script (scripts/lab-capture.mts) all read a run the same way, and a recorded run has exactly the shape of a live one.
import { createHash } from "node:crypto";
import { haikuCostUsd, roundUsd, sumUsage, usageOf, type Usage } from "./pricing.ts";
import { parseRetrieved, type Retrieved } from "./retrieval.ts";
import type { SseEvent } from "./sse.ts";

export type Arm = "haiku" | "super";
export const AGENTS: Record<Arm, string> = { haiku: "resume-ask-eval-haiku", super: "resume-ask-eval-super" };

export type ToolCall = { id: string; name: string; args: unknown; result: string | null; status: string | null };
export type Step =
  | { kind: "model"; model: string | null; usage: Usage | null; cost_usd: number | null; stop: string | null; tools: string[] }
  | { kind: "tool"; name: string; status: string | null };

/** What stops a run early: more model calls or tool calls than the Lab allows, more output tokens than it will pay for,
 *  or a model call whose prompt alone passes the cap (retrieved context included; Haiku's long-prompt price starts at 100K). */
export type Limits = { maxModelCalls: number; maxToolCalls: number; maxOutputTokens: number; maxInputTokens: number };
export type Breach = { limit: "steps" | "tool_calls" | "output_tokens" | "input_tokens"; detail: string };

export type RunStatus = "success" | "error" | "cancelled" | "limit" | "timeout";

export type RunSummary = {
  arm: Arm;
  agent: string;
  model: string | null;
  status: RunStatus;
  error: string | null;
  /** Which cap stopped the run, or the time cap ("time"). */
  limit: string | null;
  run_id: string | null;
  /** The run's Langfuse trace id: the first 16 bytes of SHA-256(run_id), hex (agent-protocol langfuse_traces.trace_id_of). */
  trace_id: string | null;
  question: string;
  answer: string;
  /** False when the run stopped before its model gave a final answer (what is in `answer` is what had streamed). */
  complete: boolean;
  /** From the request to the first streamed event of each kind, in milliseconds. `queue_ms`: until the server started the run
   *  (the agent server queues a run until its model has room; Super's wait shows here). `retrieval_ms`: from then until the
   *  retrieved passages were in the state. `ttft_ms`: the first token of any kind (reasoning, answer or a tool call's
   *  arguments); `first_text_ms`: the first token of the answer itself. */
  timing: { queue_ms: number | null; retrieval_ms: number | null; ttft_ms: number | null; first_text_ms: number | null; total_ms: number };
  usage: Usage & { model_calls: number };
  /** Haiku's dollars at its price list (lib/lab/pricing.ts); null for Super, which runs on Leo's own GPU: "$0, local". */
  cost_usd: number | null;
  local: boolean;
  tool_calls: ToolCall[];
  steps: Step[];
  retrieved: Retrieved | null;
};

export type Emit =
  | { type: "start"; run_id: string }
  | { type: "phase"; phase: "queued" | "retrieving" | "thinking" | "answering" | "tool" }
  | { type: "token"; text: string }
  | { type: "retrieved"; retrieved: Retrieved; retrieval_ms: number }
  | { type: "tool"; call: { id: string; name: string; args: unknown } }
  | { type: "tool_result"; id: string; status: string | null; result: string };

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export const traceIdOf = (runId: string) => createHash("sha256").update(runId, "utf8").digest().subarray(0, 16).toString("hex");

export function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => (typeof part === "string" ? part : part && part.type === "text" && typeof part.text === "string" ? part.text : ""))
    .join("");
}

const reasoningOf = (chunk: Json): string => {
  const blocks = Array.isArray(chunk.content) ? chunk.content : [];
  const fromBlocks = blocks.map((b: Json) => (b && b.type === "thinking" && typeof b.thinking === "string" ? b.thinking : "")).join("");
  const kw = chunk.additional_kwargs ?? {};
  const extra = [kw.reasoning_content, kw.reasoning].find((v) => typeof v === "string" && v) ?? "";
  return fromBlocks + extra;
};

const isAi = (m: Json) => typeof m?.type === "string" && /^ai/i.test(m.type);

export class RunCollector {
  readonly arm: Arm;
  readonly question: string;
  private readonly limits: Limits;
  private runId: string | null = null;
  private values: Json | null = null;
  private ttft: number | null = null;
  private firstText: number | null = null;
  private startedMs: number | null = null;
  private retrievalMs: number | null = null;
  private streamed = "";
  private phase: string | null = null;
  private seenRetrieved = "";
  private seenCalls = new Set<string>();
  private seenResults = new Set<string>();
  private error: string | null = null;
  private lastAt = 0;

  constructor(arm: Arm, question: string, limits: Limits) {
    this.arm = arm;
    this.question = question;
    this.limits = limits;
  }

  get run(): string | null {
    return this.runId;
  }

  /** Whether the server has started the run (its first `values` event is in): a run queued for a model has not. */
  get began(): boolean {
    return this.startedMs !== null;
  }

  /** Feed one upstream event, `atMs` after the run was started; returns what to tell the browser. */
  push(event: SseEvent, atMs: number): Emit[] {
    this.lastAt = atMs;
    const out: Emit[] = [];
    let data: unknown;
    try {
      data = JSON.parse(event.data);
    } catch {
      return out;
    }
    const name = event.event;
    if (name === "metadata") {
      const id = (data as Json)?.run_id;
      if (typeof id === "string" && !this.runId) {
        this.runId = id;
        out.push({ type: "start", run_id: id });
        this.setPhase("queued", out);
      }
    } else if (name === "values") {
      this.onValues(Array.isArray(data) && data.length === 2 && typeof data[0] === "string" ? (data[1] as Json) : (data as Json), atMs, out);
    } else if (name === "messages" || (name.startsWith("messages/") && name !== "messages/metadata")) {
      const chunk = Array.isArray(data) ? (Array.isArray(data[0]) ? data[0][0] : data[0]) : data;
      if (chunk && isAi(chunk as Json)) this.onChunk(chunk as Json, atMs, out);
    } else if (name === "error") {
      const detail = data as Json;
      this.error = String(detail?.message ?? detail?.error ?? event.data).slice(0, 500);
    }
    return out;
  }

  private setPhase(phase: Extract<Emit, { type: "phase" }>["phase"], out: Emit[]) {
    if (this.phase === phase) return;
    this.phase = phase;
    out.push({ type: "phase", phase });
  }

  private onChunk(chunk: Json, atMs: number, out: Emit[]) {
    const text = textOf(chunk.content);
    const reasoning = reasoningOf(chunk);
    const calling = Array.isArray(chunk.tool_call_chunks) && chunk.tool_call_chunks.some((c: Json) => c?.name || c?.args);
    if ((text || reasoning || calling) && this.ttft === null) this.ttft = atMs;
    if (calling) this.setPhase("tool", out);
    else if (text) {
      if (this.firstText === null) this.firstText = atMs;
      this.setPhase("answering", out);
      this.streamed += text;
      out.push({ type: "token", text });
    } else if (reasoning) this.setPhase("thinking", out);
  }

  private onValues(state: Json, atMs: number, out: Emit[]) {
    if (!state || typeof state !== "object") return;
    this.values = state;
    if (this.startedMs === null) {
      this.startedMs = atMs;
      this.setPhase("retrieving", out);
    }
    const retrieved = typeof state.retrieved === "string" ? state.retrieved : "";
    if (retrieved && retrieved !== this.seenRetrieved) {
      this.seenRetrieved = retrieved;
      if (this.retrievalMs === null) this.retrievalMs = atMs - (this.startedMs ?? atMs);
      const parsed = parseRetrieved(retrieved);
      if (parsed) out.push({ type: "retrieved", retrieved: parsed, retrieval_ms: this.retrievalMs });
    }
    const added = this.added();
    for (const m of added) {
      if (isAi(m)) {
        for (const c of m.tool_calls ?? []) {
          if (c?.id && !this.seenCalls.has(c.id)) {
            this.seenCalls.add(c.id);
            out.push({ type: "tool", call: { id: c.id, name: String(c.name ?? ""), args: c.args ?? {} } });
          }
        }
      } else if (m.type === "tool" && m.tool_call_id && !this.seenResults.has(m.tool_call_id)) {
        this.seenResults.add(m.tool_call_id);
        out.push({ type: "tool_result", id: m.tool_call_id, status: m.status ?? null, result: textOf(m.content) });
      }
    }
  }

  /** The messages the run itself added: everything after the last human one. */
  private added(): Json[] {
    const messages: Json[] = Array.isArray(this.values?.messages) ? this.values!.messages : [];
    let at = -1;
    messages.forEach((m, i) => {
      if (m?.type === "human") at = i;
    });
    return messages.slice(at + 1).filter((m) => m && typeof m === "object");
  }

  /** The first cap the run has passed, if any. Checked by the runner after each event. */
  breach(): Breach | null {
    const added = this.added();
    const ai = added.filter(isAi);
    const calls = added.filter(isAi).reduce((n, m) => n + (m.tool_calls?.length ?? 0), 0);
    if (ai.length > this.limits.maxModelCalls) return { limit: "steps", detail: `more than ${this.limits.maxModelCalls} model calls` };
    if (calls > this.limits.maxToolCalls) return { limit: "tool_calls", detail: `more than ${this.limits.maxToolCalls} tool calls` };
    const usages = ai.map((m) => usageOf(m.usage_metadata)).filter((u): u is Usage => !!u);
    if (usages.reduce((n, u) => n + u.output_tokens, 0) > this.limits.maxOutputTokens) {
      return { limit: "output_tokens", detail: `more than ${this.limits.maxOutputTokens} output tokens` };
    }
    if (usages.some((u) => u.input_tokens > this.limits.maxInputTokens)) {
      return { limit: "input_tokens", detail: `a prompt of more than ${this.limits.maxInputTokens} tokens` };
    }
    return null;
  }

  /** What the run has cost so far, as far as its messages say (a Haiku run's dollars; 0 for Super). Counts the calls
   *  that have finished: the one in flight reports its tokens only when it ends. */
  costSoFar(): number {
    if (this.arm !== "haiku") return 0;
    return roundUsd(this.added().filter(isAi).reduce((sum, m) => {
      const u = usageOf(m.usage_metadata);
      return sum + (u ? haikuCostUsd(u) : 0);
    }, 0));
  }

  summary(status: RunStatus, totalMs: number, opts: { error?: string | null; limit?: string | null } = {}): RunSummary {
    const added = this.added();
    const ai = added.filter(isAi);
    const results = new Map<string, Json>();
    for (const m of added) if (m.type === "tool" && m.tool_call_id) results.set(m.tool_call_id, m);

    const tool_calls: ToolCall[] = [];
    const steps: Step[] = [];
    const usages: Usage[] = [];
    let model: string | null = null;
    for (const m of added) {
      if (isAi(m)) {
        const usage = usageOf(m.usage_metadata);
        if (usage) usages.push(usage);
        const meta = m.response_metadata ?? {};
        model = model ?? meta.model_name ?? meta.model ?? null;
        const names = (m.tool_calls ?? []).map((c: Json) => String(c?.name ?? ""));
        steps.push({
          kind: "model", model: meta.model_name ?? meta.model ?? null, usage,
          cost_usd: this.arm === "haiku" && usage ? roundUsd(haikuCostUsd(usage)) : null,
          stop: meta.stop_reason ?? meta.finish_reason ?? null, tools: names,
        });
        for (const c of m.tool_calls ?? []) {
          const reply = results.get(c.id);
          tool_calls.push({ id: String(c.id ?? ""), name: String(c.name ?? ""), args: c.args ?? {}, result: reply ? textOf(reply.content) : null, status: reply?.status ?? null });
        }
      } else if (m.type === "tool") {
        steps.push({ kind: "tool", name: String(m.name ?? ""), status: m.status ?? null });
      }
    }

    const final = [...ai].reverse().find((m) => !(m.tool_calls?.length));
    const finalText = final ? textOf(final.content).trim() : "";
    const total = sumUsage(usages);
    const cost = this.arm === "haiku" ? roundUsd(usages.reduce((n, u) => n + haikuCostUsd(u), 0)) : null;
    const failed = status === "success" && !finalText;
    return {
      arm: this.arm, agent: AGENTS[this.arm], model, status: failed ? "error" : status,
      error: opts.error ?? this.error ?? (failed ? "the run ended without an answer" : null),
      limit: opts.limit ?? null,
      run_id: this.runId, trace_id: this.runId ? traceIdOf(this.runId) : null,
      question: this.question, answer: finalText || this.streamed.trim(), complete: !!finalText,
      timing: { queue_ms: this.startedMs, retrieval_ms: this.retrievalMs, ttft_ms: this.ttft, first_text_ms: this.firstText, total_ms: totalMs },
      usage: { ...total, model_calls: ai.length },
      cost_usd: cost, local: this.arm === "super",
      tool_calls, steps, retrieved: parseRetrieved(this.seenRetrieved),
    };
  }

  /** When the last event arrived (the run's elapsed time if it ended there). */
  get elapsedMs() {
    return this.lastAt;
  }
}
