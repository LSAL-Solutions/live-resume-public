import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { AskRun, OFFLINE, BUSY, THREAD_KEY, cleanTraceBase, paragraphs, sessionUrl, traceIdOf, traceUrl } from "./ask-run.ts";
import { LOOKING } from "./ask-notes.ts";
import { DEFAULT_LOOKING, CONTEXTS, lookingFor } from "./landing.ts";
import { traceIdOf as serverTraceIdOf } from "./lab/collector.ts";
import { readSse, sseFrame, type SseEvent } from "./lab/sse.ts";

// Real streams from the agent server (the Lab's fixtures, lib/lab/fixtures): the events of one run each, as the proxy passes
// them on (messages-tuple and values).
type Capture = { events: { t: number; event: string; data: string }[] };
const load = (name: string): Capture => JSON.parse(readFileSync(new URL(`./lab/fixtures/${name}.json`, import.meta.url), "utf8"));
const frames = (capture: Capture) => capture.events.map((e) => `event: ${e.event}\ndata: ${e.data}\n\n`).join("");

const run = (events: SseEvent[]) => {
  const r = new AskRun();
  for (const e of events) r.push(e);
  return r;
};
const ev = (event: string, data: unknown): SseEvent => ({ event, data: JSON.stringify(data) });
const chunk = (id: string, content: unknown, extra: Record<string, unknown> = {}) => ev("messages", [{ type: "AIMessageChunk", id, content, tool_call_chunks: [], ...extra }, {}]);

test("the trace id is the first 16 bytes of SHA-256 of the run id, as the agent server works it out", async () => {
  // known values, from `printf %s <run id> | sha256sum | cut -c1-32`
  assert.equal(await traceIdOf("6aa3c646-719a-4976-be56-bfa39b0d3ce1"), "37e93d0977859ceaa2f3ba8a100745f3");
  assert.equal(await traceIdOf("c12b8756-75e0-4ee0-8698-4f6ae21cee64"), "20659226fd5404fb4a8c1f4084b55bd0");
  for (const id of ["6aa3c646-719a-4976-be56-bfa39b0d3ce1", "c12b8756-75e0-4ee0-8698-4f6ae21cee64", "run-é", ""]) {
    const got = await traceIdOf(id);
    assert.match(got, /^[0-9a-f]{32}$/);
    assert.equal(got, serverTraceIdOf(id));
  }
});

test("the trace base is a plain http(s) address without a trailing slash, sign-in, query or fragment", () => {
  assert.equal(cleanTraceBase("https://langfuse.ctechgrp.com/project/abc123/traces"), "https://langfuse.ctechgrp.com/project/abc123/traces");
  assert.equal(cleanTraceBase("  https://langfuse.ctechgrp.com/project/abc123/traces/// "), "https://langfuse.ctechgrp.com/project/abc123/traces");
  assert.equal(cleanTraceBase("http://127.0.0.1:3000/project/p/traces/"), "http://127.0.0.1:3000/project/p/traces");
  assert.equal(cleanTraceBase("https://langfuse.ctechgrp.com/"), "https://langfuse.ctechgrp.com");
  for (const bad of [undefined, null, 7, "", "   ", "langfuse.ctechgrp.com/traces", "javascript:alert(1)", "data:text/html,x", "ftp://x/y", "https://u:p@langfuse.ctechgrp.com/traces", "https://x/traces?a=1", "https://x/traces#t"]) {
    assert.equal(cleanTraceBase(bad), null, String(bad));
  }
});

test("an eval run's session link is the trace base's /sessions and the eval- session id, and nothing else", () => {
  const base = "https://langfuse.ctechgrp.com/project/agent-harness/traces";
  const id = "eval-dev-ask-grounding-1-haiku-e284d1185880-20261208T161940Z";
  assert.equal(sessionUrl(base, id), `https://langfuse.ctechgrp.com/project/agent-harness/sessions/${id}`);
  for (const bad of [null, undefined, "", "4f1c2a9e-1111-2222-3333-444455556666", "eval-../../x", "eval-a b", "eval-"]) {
    assert.equal(sessionUrl(base, bad), null, String(bad));
  }
  assert.equal(sessionUrl(null, id), null);
  assert.equal(sessionUrl("https://langfuse.ctechgrp.com/project/agent-harness", id), null);
});

test("the trace link is the base and the trace id; no base, or no trace id, no link", async () => {
  const id = await traceIdOf("6aa3c646-719a-4976-be56-bfa39b0d3ce1");
  const base = "https://langfuse.ctechgrp.com/project/abc123/traces";
  assert.equal(traceUrl(base, id), `${base}/${id}`);
  assert.equal(traceUrl(null, id), null);
  assert.equal(traceUrl(base, "../../x"), null);
  assert.equal(traceUrl(base, ""), null);
});

test("a Haiku run: the run id, the answer growing as it streams, the whole answer at the end", async () => {
  const capture = load("haiku-sandbox");
  const events: SseEvent[] = [];
  for await (const e of readSse(new Response(frames(capture)).body!)) events.push(e);
  assert.equal(events.length, capture.events.length);

  const r = new AskRun();
  const seen: string[] = [];
  for (const e of events) {
    r.push(e);
    if (!seen.length || seen[seen.length - 1] !== r.text) seen.push(r.text);
  }
  assert.equal(r.runId, "6aa3c646-719a-4976-be56-bfa39b0d3ce1");
  assert.equal(r.ended, true);
  assert.equal(r.error, null);
  assert.match(r.text, /^Each sandbox gets 1 GiB of memory/);
  assert.match(r.text, /ask Leo directly\.$/);
  // it streamed: the first text was a few words, and every step was a prefix of the next
  assert.equal(seen[0], "", "the first events carry no answer");
  assert.ok(seen.length > 20);
  assert.equal(seen[1], "Each sandbox gets");
  for (let i = 2; i < seen.length - 1; i++) assert.ok(seen[i].startsWith(seen[i - 1]), `step ${i}`);
  assert.equal(await traceIdOf(r.runId!), serverTraceIdOf(r.runId!));
});

test("a Super run: its reasoning is not the answer", () => {
  const capture = load("super-sandbox");
  const events = capture.events.map((e) => ({ event: e.event, data: e.data }));
  const r = new AskRun();
  let mid = "";
  events.forEach((e, i) => {
    r.push(e);
    if (i === 10) mid = r.text;
  });
  assert.equal(r.runId, "c12b8756-75e0-4ee0-8698-4f6ae21cee64");
  assert.match(r.text, /^One sandbox gets 1 GiB of memory\./);
  assert.ok(!/visitor is asking/i.test(r.text) && !/visitor is asking/i.test(mid), "reasoning_content never reaches the answer");
});

test("the stream is read the same however the bytes are cut", async () => {
  const bytes = new TextEncoder().encode(frames(load("haiku-sandbox")).replace(/\n/g, "\r\n").replace(/Each sandbox/, "Each sandbox …é"));
  for (const size of [1, 7, 64, 100_000]) {
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (let at = 0; at < bytes.length; at += size) c.enqueue(bytes.slice(at, at + size));
        c.close();
      },
    });
    const events: SseEvent[] = [];
    for await (const e of readSse(stream)) events.push(e);
    const r = run(events);
    assert.equal(r.runId, "6aa3c646-719a-4976-be56-bfa39b0d3ce1", `size ${size}`);
    // the state at the end carries the model's own message, which does not have what the test put into the chunk
    assert.match(r.text, /^Each sandbox gets 1 GiB of memory/);
  }
});

test("a CRLF cut between its two bytes is one line break, not a blank line that ends the event early", async () => {
  const parts = ["event: metadata\r", "\ndata: {\"run_id\":\"r-9\"}\r\n\r", "\n"];
  const stream = new ReadableStream<Uint8Array>({ start(c) { for (const p of parts) c.enqueue(new TextEncoder().encode(p)); c.close(); } });
  const events: SseEvent[] = [];
  for await (const e of readSse(stream)) events.push(e);
  assert.deepEqual(events, [{ event: "metadata", data: '{"run_id":"r-9"}' }]);
});

test("a chunk that is only the CRLF's \\n completes the pair, so the next chunk's \\n is a real blank line", async () => {
  const parts = ["event: a\r\ndata: 1\r", "\n", "\nevent: b\r\ndata: 2\r\n\r\n"];
  const stream = new ReadableStream<Uint8Array>({ start(c) { for (const p of parts) c.enqueue(new TextEncoder().encode(p)); c.close(); } });
  const events: SseEvent[] = [];
  for await (const e of readSse(stream)) events.push(e);
  assert.deepEqual(events, [{ event: "a", data: "1" }, { event: "b", data: "2" }]);
});

test("a message that calls a tool is not the answer; the message after it is", () => {
  const r = run([
    ev("metadata", { run_id: "r-1" }),
    chunk("m1", "Let me look that up. "),
    chunk("m1", "", { tool_call_chunks: [{ name: "search_knowledge", args: "{" }] }),
    ev("values", { messages: [{ type: "human", content: "q" }, { type: "ai", id: "m1", content: "Let me look that up.", tool_calls: [{ id: "t", name: "search_knowledge", args: {} }] }, { type: "tool", tool_call_id: "t", content: "passage" }] }),
    chunk("m2", [{ type: "thinking", thinking: "hm" }, { type: "text", text: "The answer " }]),
    chunk("m2", [{ type: "text", text: "is two." }]),
  ]);
  assert.equal(r.text, "The answer is two.");
  r.push(ev("values", { messages: [{ type: "human", content: "q" }, { type: "ai", id: "m1", content: "Let me look that up.", tool_calls: [{ id: "t", name: "x", args: {} }] }, { type: "tool", content: "p" }, { type: "ai", id: "m2", content: [{ type: "text", text: "The answer is two." }], tool_calls: [] }] }));
  assert.equal(r.text, "The answer is two.");
});

test("while the model has only called a tool so far there is no answer", () => {
  const r = run([
    ev("metadata", { run_id: "r-2" }),
    chunk("m1", "Looking. "),
    chunk("m1", "", { tool_call_chunks: [{ name: "search_knowledge", args: "" }] }),
    ev("values", { messages: [{ type: "human", content: "q" }, { type: "ai", content: "Looking.", tool_calls: [{ id: "t", name: "search_knowledge", args: {} }] }] }),
  ]);
  assert.equal(r.text, "");
});

test("an earlier answer on the thread is not this question's answer", () => {
  const r = run([ev("values", { messages: [{ type: "human", content: "first" }, { type: "ai", content: "old answer" }, { type: "human", content: "second" }] })]);
  assert.equal(r.text, "");
});

test("an error event is kept, and what streamed before it stays", () => {
  const r = run([ev("metadata", { run_id: "r-3" }), chunk("m1", "Half an"), ev("error", { error: "Boom", message: "the model failed" })]);
  assert.equal(r.error, "the model failed");
  assert.equal(r.text, "Half an");
  assert.equal(run([ev("error", { error: "Boom" })]).error, "Boom");
  assert.equal(run([{ event: "error", data: "plain words" }]).error, "plain words");
});

test("events that are not understood are skipped", () => {
  const r = run([{ event: "messages", data: "{not json" }, { event: "metadata", data: "null" }, ev("metadata", { run_id: 5 }), ev("messages", null), ev("values", null), ev("custom", { x: 1 }), { event: "end", data: "null" }]);
  assert.equal(r.runId, null);
  assert.equal(r.text, "");
  assert.equal(r.ended, true);
  assert.equal(sseFrame("end", null), "event: end\ndata: null\n\n");
});

test("the answer is paragraphs on blank lines", () => {
  assert.deepEqual(paragraphs("One.\n\nTwo\nstill two.\n \n\n  Three.  \n"), ["One.", "Two\nstill two.", "Three."]);
  assert.deepEqual(paragraphs(""), []);
  assert.deepEqual(paragraphs("<b>x</b>\n\n<script>"), ["<b>x</b>", "<script>"]);
});

test("the chat tells the agent where the visitor is: the harness for its notes, the landing for the rest", () => {
  assert.equal(DEFAULT_LOOKING, LOOKING[0]);
  for (const key of Object.keys(CONTEXTS)) {
    const looking = lookingFor(key);
    assert.ok(LOOKING.includes(looking), `${key}: ${looking}`);
    assert.equal(looking, /^n\d$/.test(key) ? "the harness" : DEFAULT_LOOKING, key);
  }
  assert.equal(lookingFor(""), DEFAULT_LOOKING);
  assert.equal(lookingFor("n9"), DEFAULT_LOOKING, "a key the chat doesn't have");
  assert.equal(lookingFor("constructor"), DEFAULT_LOOKING);
});

test("the drawer keeps its thread where /build's Ask does, and says what /api/ask says", () => {
  const chat = readFileSync(new URL("../components/harness-build/AskChat.jsx", import.meta.url), "utf8");
  assert.ok(chat.includes(`export const THREAD_KEY = "${THREAD_KEY}";`), "AskChat.jsx's THREAD_KEY");
  assert.ok(chat.includes(`export const OFFLINE = "${OFFLINE}";`), "AskChat.jsx's OFFLINE");
  assert.match(BUSY, /busy right now/);
});
