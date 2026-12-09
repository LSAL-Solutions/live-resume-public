import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { RunCollector, traceIdOf, type Arm } from "./collector.ts";
import { parseRetrieved } from "./retrieval.ts";
import { readSse } from "./sse.ts";

// Real streams from the agent server (2026-12-08, the question "How much memory does one sandbox get?" on each arm):
// every event with the second it arrived. Trimmed: skills and memory dropped from the thread values, most of Super's
// reasoning chunks, intermediate values.
type Capture = { arm: Arm; question: string; total_s: number; events: { t: number; event: string; data: string }[] };
const load = (name: string): Capture => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));
const LIMITS = { maxModelCalls: 8, maxToolCalls: 12, maxOutputTokens: 6000, maxInputTokens: 100_000 };

function play(capture: Capture, limits = LIMITS) {
  const run = new RunCollector(capture.arm, capture.question, limits);
  const emitted = capture.events.flatMap((e) => run.push({ event: e.event, data: e.data }, Math.round(e.t * 1000)));
  return { run, emitted, summary: run.summary("success", Math.round(capture.total_s * 1000)) };
}

test("a Haiku run: answer, tokens, dollars, timings, trace id", () => {
  const { summary, emitted } = play(load("haiku-sandbox"));
  assert.equal(summary.model, "claude-haiku-5-5");
  assert.match(summary.answer, /^Each sandbox gets 1 GiB of memory/);
  assert.equal(summary.complete, true);
  assert.equal(summary.status, "success");
  assert.equal(summary.usage.input_tokens, 16574);
  assert.equal(summary.usage.output_tokens, 377);
  assert.equal(summary.usage.model_calls, 1);
  assert.equal(summary.cost_usd, 0.00226);
  assert.equal(summary.local, false);
  assert.equal(summary.trace_id, traceIdOf(summary.run_id!));
  assert.equal(summary.trace_id!.length, 32);
  // the run began 86 ms in; the passages were in 64 ms later; the first answer token came at 1.89 s
  assert.deepEqual([summary.timing.queue_ms, summary.timing.retrieval_ms, summary.timing.ttft_ms, summary.timing.first_text_ms], [86, 64, 1892, 1892]);
  // the tokens the browser sees add up to the answer, and the phases come in order
  const streamed = emitted.filter((e) => e.type === "token").map((e) => (e as { text: string }).text).join("");
  assert.equal(streamed.trim(), summary.answer);
  assert.deepEqual(emitted.filter((e) => e.type === "phase").map((e) => (e as { phase: string }).phase), ["queued", "retrieving", "answering"]);
});

test("the retrieved block is read into passages per mount, whole", () => {
  const { summary } = play(load("haiku-sandbox"));
  const mounts = summary.retrieved!.mounts;
  assert.deepEqual(mounts.map((m) => [m.mount, m.passages.length]), [["/library/resume/", 8], ["/library/resume-docs/", 8]]);
  const first = mounts[0].passages[0];
  assert.equal(first.title, "The harness: how it is built");
  assert.equal(first.path, "/library/resume/harness/architecture.md");
  assert.equal(first.lines, "27-40");
  assert.equal(first.as_of, "2026-10-27");
  assert.match(first.text, /^Code runs in a sandbox, and the sandbox is fenced\./);
  assert.match(first.text, /One sandbox: 500m CPU, 1 GiB memory and 5 GiB disk/); // whole: nothing is cut
  assert.match(summary.retrieved!.note, /^Here is the information from the knowledge base/);
});

test("a Super run: local ($0), reasoning is not the answer, and the wait for a model slot is its own number", () => {
  const { summary, emitted } = play(load("super-sandbox"));
  assert.equal(summary.model, "nemotron-3-super");
  assert.equal(summary.local, true);
  assert.equal(summary.cost_usd, null);
  assert.equal(summary.complete, true);
  assert.match(summary.answer, /^One sandbox gets 1 GiB of memory/);
  assert.ok(summary.usage.reasoning_tokens > 0);
  assert.ok(summary.timing.queue_ms! > 1000, "the agent server queues a run until Super has room; the wait shows as queue_ms");
  assert.ok(summary.timing.ttft_ms! >= summary.timing.queue_ms!);
  assert.ok(summary.timing.first_text_ms! > summary.timing.ttft_ms!, "Super reasons before it answers");
  const tokens = emitted.filter((e) => e.type === "token").map((e) => (e as { text: string }).text).join("");
  assert.equal(tokens.trim(), summary.answer, "no reasoning text reaches the browser");
  const phases = emitted.filter((e) => e.type === "phase").map((e) => (e as { phase: string }).phase);
  assert.deepEqual(phases, ["queued", "retrieving", "thinking", "answering"]);
});

test("tool calls are listed with their arguments and results, and a result arrives as its own event", () => {
  const run = new RunCollector("haiku", "q", LIMITS);
  const state = (messages: unknown[]) => JSON.stringify({ messages, retrieved: "" });
  const human = { type: "human", content: "q" };
  const call = { type: "ai", content: [], tool_calls: [{ id: "t1", name: "search_knowledge", args: { query: "x", base: "library-resume-archive" } }], usage_metadata: { input_tokens: 1000, output_tokens: 50, input_token_details: { cache_read: 900 } }, response_metadata: { model_name: "claude-haiku-5-5", stop_reason: "tool_use" } };
  const result = { type: "tool", name: "search_knowledge", tool_call_id: "t1", status: "success", content: "nothing found" };
  const final = { type: "ai", content: [{ type: "text", text: "I can't see that." }], tool_calls: [], usage_metadata: { input_tokens: 1200, output_tokens: 20 }, response_metadata: { model_name: "claude-haiku-5-5", stop_reason: "end_turn" } };
  const a = run.push({ event: "values", data: state([human, call]) }, 100);
  assert.deepEqual(a.map((e) => e.type), ["phase", "tool"]);
  const b = run.push({ event: "values", data: state([human, call, result]) }, 200);
  assert.deepEqual(b.map((e) => e.type), ["tool_result"]);
  run.push({ event: "values", data: state([human, call, result, final]) }, 300);
  const s = run.summary("success", 400);
  assert.deepEqual(s.tool_calls, [{ id: "t1", name: "search_knowledge", args: { query: "x", base: "library-resume-archive" }, result: "nothing found", status: "success" }]);
  assert.deepEqual(s.steps.map((x) => x.kind), ["model", "tool", "model"]);
  assert.equal(s.usage.model_calls, 2);
  assert.equal(s.answer, "I can't see that.");
});

test("a run that stops before its model answers is reported as it is, with what had streamed", () => {
  const run = new RunCollector("super", "q", LIMITS);
  run.push({ event: "messages", data: JSON.stringify([{ type: "AIMessageChunk", content: "Part of an ans", tool_calls: [] }, {}]) }, 10);
  const s = run.summary("timeout", 200_000, { error: "Stopped after 200 seconds.", limit: "time" });
  assert.equal(s.status, "timeout");
  assert.equal(s.complete, false);
  assert.equal(s.answer, "Part of an ans");
  assert.equal(s.limit, "time");
});

test("caps: model calls, tool calls, output tokens and a prompt past the cap each stop a run", () => {
  const ai = (usage: object, calls = 0) => ({ type: "ai", content: [], tool_calls: Array.from({ length: calls }, (_, i) => ({ id: `c${i}`, name: "ls", args: {} })), usage_metadata: usage });
  const feed = (limits: typeof LIMITS, messages: unknown[]) => {
    const run = new RunCollector("haiku", "q", limits);
    run.push({ event: "values", data: JSON.stringify({ messages: [{ type: "human", content: "q" }, ...messages] }) }, 1);
    return run.breach();
  };
  assert.equal(feed(LIMITS, [ai({ input_tokens: 10, output_tokens: 10 })]), null);
  assert.equal(feed({ ...LIMITS, maxModelCalls: 2 }, [ai({}), ai({}), ai({})])?.limit, "steps");
  assert.equal(feed({ ...LIMITS, maxToolCalls: 3 }, [ai({}, 4)])?.limit, "tool_calls");
  assert.equal(feed({ ...LIMITS, maxOutputTokens: 100 }, [ai({ output_tokens: 60 }), ai({ output_tokens: 60 })])?.limit, "output_tokens");
  assert.equal(feed({ ...LIMITS, maxInputTokens: 50_000 }, [ai({ input_tokens: 60_000 })])?.limit, "input_tokens");
});

test("the cost so far counts the model calls that have finished", () => {
  const run = new RunCollector("haiku", "q", LIMITS);
  run.push({ event: "values", data: JSON.stringify({ messages: [{ type: "human", content: "q" }, { type: "ai", content: [], tool_calls: [], usage_metadata: { input_tokens: 50_000, output_tokens: 1_000 } }] }) }, 1);
  assert.equal(run.costSoFar(), 0.0055); // 50,000 x $0.10 + 1,000 x $0.50, per million
});

test("the retrieval parser keeps a passage title with parentheses and survives a block it doesn't know", () => {
  const block = "Here is the information: note.\n\nFrom /library/resume/:\n\n[Notes (draft) (/library/resume/a.md, lines 1-3, as of 2026-01-02)]\nline one\n\n[Plain (/library/resume/b.md)]\nline two\n";
  const r = parseRetrieved(block)!;
  assert.equal(r.mounts[0].passages[0].title, "Notes (draft)");
  assert.equal(r.mounts[0].passages[0].text, "line one");
  assert.equal(r.mounts[0].passages[1].lines, null);
  assert.equal(parseRetrieved("")?.mounts, undefined);
  assert.equal(parseRetrieved("no sections here")!.mounts.length, 0);
});

test("the SSE reader joins events split across reads, with CRLF and comments", async () => {
  const parts = [": ping\r\n\r\nevent: va", "lues\r\ndata: {\"a\":", "1}\r\n\r\nevent: end\r\ndata: null\r\n\r\n"];
  const body = new ReadableStream<Uint8Array>({ start(c) { for (const p of parts) c.enqueue(new TextEncoder().encode(p)); c.close(); } });
  const seen: unknown[] = [];
  for await (const e of readSse(body)) seen.push(e);
  assert.deepEqual(seen, [{ event: "values", data: '{"a":1}' }, { event: "end", data: "null" }]);
});
