// What a model call used and what it cost, from LangChain's `usage_metadata` as the agent server streams it. Pure: no
// Astro, no I/O, so the Lab's server, its tests and the capture script (scripts/lab-capture.mts) share one reading.
//
// LangChain's convention: `input_tokens` is the whole prompt, cached tokens included; `input_token_details` says how much
// of it was read from the cache (`cache_read`) or written to it (`cache_creation`, a write with no stated lifetime, and
// `ephemeral_5m_input_tokens` / `ephemeral_1h_input_tokens`, the two lifetimes the SDK lists apart; they add up, they do
// not overlap). `output_tokens` includes the model's reasoning (`output_token_details.reasoning`).

export type Usage = {
  /** The whole prompt, as LangChain counts it: uncached, cache reads and cache writes together. */
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  /** Cache writes with a 5-minute lifetime (a write that names no lifetime is one: the API's default). */
  cache_write_5m_tokens: number;
  cache_write_1h_tokens: number;
  reasoning_tokens: number;
};

const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0);
const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});

export function usageOf(usageMetadata: unknown): Usage | null {
  const u = record(usageMetadata);
  if (!("input_tokens" in u) && !("output_tokens" in u)) return null;
  const input = record(u.input_token_details);
  return {
    input_tokens: num(u.input_tokens),
    output_tokens: num(u.output_tokens),
    cache_read_tokens: num(input.cache_read),
    cache_write_5m_tokens: num(input.cache_creation) + num(input.ephemeral_5m_input_tokens),
    cache_write_1h_tokens: num(input.ephemeral_1h_input_tokens),
    reasoning_tokens: num(record(u.output_token_details).reasoning),
  };
}

export const uncachedInput = (u: Usage) =>
  Math.max(0, u.input_tokens - u.cache_read_tokens - u.cache_write_5m_tokens - u.cache_write_1h_tokens);

// Claude Haiku 5.5, dollars per million tokens (the owner's figures, 2026-12-08): prompts up to 100K tokens cost
// $0.10 in and $0.50 out; above that, $0.50 and $2.50. A cache read costs 0.1x the input price, a 5-minute cache write
// 1.25x; a 1-hour write 2x (Anthropic's standard multiplier; the harness doesn't use it).
export const HAIKU_PRICES = {
  longPromptTokens: 100_000,
  short: { input: 0.1, output: 0.5 },
  long: { input: 0.5, output: 2.5 },
  cacheRead: 0.1,
  cacheWrite5m: 1.25,
  cacheWrite1h: 2,
} as const;

/** The dollars one Haiku call cost. Each call is priced on its own prompt: the tier is that call's. */
export function haikuCostUsd(u: Usage): number {
  const tier = u.input_tokens > HAIKU_PRICES.longPromptTokens ? HAIKU_PRICES.long : HAIKU_PRICES.short;
  const input =
    uncachedInput(u) * tier.input +
    u.cache_read_tokens * tier.input * HAIKU_PRICES.cacheRead +
    u.cache_write_5m_tokens * tier.input * HAIKU_PRICES.cacheWrite5m +
    u.cache_write_1h_tokens * tier.input * HAIKU_PRICES.cacheWrite1h;
  return (input + u.output_tokens * tier.output) / 1_000_000;
}

/** Dollars, rounded to a millionth: the ledger adds many of these and floats drift. */
export const roundUsd = (usd: number) => Math.round(usd * 1e6) / 1e6;

export const sumUsage = (calls: Usage[]): Usage =>
  calls.reduce(
    (t, u) => ({
      input_tokens: t.input_tokens + u.input_tokens,
      output_tokens: t.output_tokens + u.output_tokens,
      cache_read_tokens: t.cache_read_tokens + u.cache_read_tokens,
      cache_write_5m_tokens: t.cache_write_5m_tokens + u.cache_write_5m_tokens,
      cache_write_1h_tokens: t.cache_write_1h_tokens + u.cache_write_1h_tokens,
      reasoning_tokens: t.reasoning_tokens + u.reasoning_tokens,
    }),
    { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_5m_tokens: 0, cache_write_1h_tokens: 0, reasoning_tokens: 0 },
  );
