import assert from "node:assert/strict";
import { test } from "node:test";
import { haikuCostUsd, roundUsd, sumUsage, uncachedInput, usageOf } from "./pricing.ts";

// The first usage is a real Haiku 5.5 call from the agent server (a sandbox-memory question, 2026-12-08).
test("a real Haiku call: a 5-minute cache write, a little uncached input, the answer's tokens", () => {
  const u = usageOf({ input_tokens: 16574, output_tokens: 377, total_tokens: 16951, input_token_details: { cache_creation: 16570, cache_read: 0 }, output_token_details: { reasoning: 248 } })!;
  assert.equal(uncachedInput(u), 4);
  assert.equal(u.cache_write_5m_tokens, 16570);
  assert.equal(u.reasoning_tokens, 248);
  // 4 x $0.10 + 16,570 x $0.125 + 377 x $0.50, per million
  assert.equal(roundUsd(haikuCostUsd(u)), 0.00226);
});

test("LangChain's two shapes of a cache write add up, they don't overlap", () => {
  const split = usageOf({ input_tokens: 15028, output_tokens: 640, input_token_details: { cache_read: 0, cache_creation: 0, ephemeral_5m_input_tokens: 15024, ephemeral_1h_input_tokens: 0 } })!;
  assert.equal(split.cache_write_5m_tokens, 15024);
  assert.equal(uncachedInput(split), 4);
  const mixed = usageOf({ input_tokens: 12339, output_tokens: 128, input_token_details: { cache_read: 11914, cache_creation: 0, ephemeral_5m_input_tokens: 423 } })!;
  assert.equal(uncachedInput(mixed), 2);
});

test("a cache read costs a tenth of the input price", () => {
  const u = usageOf({ input_tokens: 10_000, output_tokens: 0, input_token_details: { cache_read: 10_000 } })!;
  assert.equal(roundUsd(haikuCostUsd(u)), 0.0001); // 10,000 x $0.01 per million
});

test("a prompt over 100K tokens is priced at $0.50 in and $2.50 out", () => {
  const u = usageOf({ input_tokens: 150_000, output_tokens: 1000 })!;
  assert.equal(roundUsd(haikuCostUsd(u)), roundUsd((150_000 * 0.5 + 1000 * 2.5) / 1e6));
  const edge = usageOf({ input_tokens: 100_000, output_tokens: 1000 })!;
  assert.equal(roundUsd(haikuCostUsd(edge)), roundUsd((100_000 * 0.1 + 1000 * 0.5) / 1e6)); // up to 100K is the short tier
});

test("a 1-hour cache write costs twice the input price", () => {
  const u = usageOf({ input_tokens: 1_000_000 / 10, output_tokens: 0, input_token_details: { ephemeral_1h_input_tokens: 100_000 } })!;
  assert.equal(roundUsd(haikuCostUsd(u)), 0.02);
});

test("missing or odd usage reads as nothing, not as an error", () => {
  assert.equal(usageOf(undefined), null);
  assert.equal(usageOf({}), null);
  const u = usageOf({ input_tokens: "12", output_tokens: -3 })!;
  assert.equal(u.input_tokens, 0);
  assert.equal(u.output_tokens, 0);
  assert.equal(sumUsage([]).input_tokens, 0);
});
