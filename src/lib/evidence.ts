// The Evals section's numbers: src/data/evidence.json, which the agent harness's scripts/evidence.py writes (its --site view:
// the publishable numbers only, a count in place of a percent under 30 questions, and what it withheld with the reason).
// Nothing here measures anything; it finds a number by id and says it the way the page does. A number that is not in the
// file reads "not run yet" and never a guess.
import data from "../data/evidence.json";

export type Interval = { level: number; low: number; high: number; method: string };
export type Count = { passed: number; of: number };
export type Num = {
  id: string;
  label: string;
  value: number | null;
  n: number;
  stat: string;
  evaluator: string;
  kind?: string;
  dataset: string;
  dataset_version: string;
  split: "dev" | "heldout";
  revision: string;
  date: string;
  arm: string;
  ci: Interval | null;
  count: Count | null;
  display: "rate" | "count" | "value";
  flags: string[];
  reason: string;
  previous: { comparable?: boolean; why?: string } | null;
  arm_detail?: { model_id: string | null };
  served_failed?: number;
  answered?: number;
  trials?: number;
  basis?: string;
};
export type Metric = {
  evaluator: string;
  n: number;
  a: { passed: number };
  b: { passed: number };
  a_only: number;
  b_only: number;
  both: number;
  neither: number;
  p: number;
  holm_p: number | null;
  leader: "a" | "b" | null;
  lost: { a: Record<string, number>; b: Record<string, number> };
};
export type Gap = { n: number; diff: number; ci: Interval; leader: "a" | "b" | null };
export type Arm = {
  arm: string;
  model_id: string;
  provider: string;
  date: string;
  concurrency: number | null;
  cost: { usd_per_answered: number; answered: number; trials: number; basis: string } | null;
  input_tokens_mean: number | null;
  output_tokens_mean: number | null;
  model_seconds_mean: number | null;
};
export type Comparison = {
  id: string;
  dataset: string;
  dataset_version: string;
  split: "dev" | "heldout";
  revision: string;
  date: string;
  n: number;
  k: number;
  arms: { a: Arm; b: Arm };
  comparable: boolean;
  why_not?: string;
  metrics: Metric[];
  latency: Record<string, Gap>;
  /** Each question both arms ran, with its words and each arm's run: only on a dev comparison whose traces are public. */
  questions?: Question[] | null;
  /** Each arm's Langfuse session (`eval-…`), the page that lists all of its run's questions: on the same comparisons. */
  sessions?: { a: string; b: string } | null;
};
/** One arm's run of a question: its Langfuse trace id, whether it answered, and its scores (0 to 1) by evaluator. */
export type QuestionRun = { trace: string | null; status: string; scores: Record<string, number> };
export type Question = { id: string; kind: string; question: string; a: QuestionRun; b: QuestionRun };
export type Dataset = { name: string; version: string; n: Record<string, number>; n_by_kind: Record<string, Record<string, number>> };
export type Study = {
  id: string;
  title: string;
  what: string;
  dataset: string;
  split: string;
  status: "running" | "reported";
  reason: string;
  /** Each ranker in the study and the splits it has a complete run of. */
  rankers?: Record<string, string[]>;
};
export type Stage = { stage: string; runs: string; state: "partial" | "no_data"; has: string | null; waiting_on: string };
export type Withheld = { id: string; evaluator: string; reason: string; flags: string[] };
export type Missing = { dataset: string; dataset_version: string; split: string; arm: string };
export type Evidence = {
  as_of: string;
  min_n: number;
  numbers: Num[];
  comparisons: Comparison[];
  datasets: Dataset[];
  studies: Study[];
  note6: Stage[];
  withheld: Withheld[];
  missing_arms: Missing[];
};

export const evidence = data as unknown as Evidence;

const byId = new Map(evidence.numbers.map((n) => [n.id, n]));
export const find = (id: string): Num | null => byId.get(id) ?? null;

/** The id of a dataset's series for an arm, as scripts/evidence.py names it. */
export const series = (dataset: string, version: string, split: string, arm: string) =>
  `${dataset}@${version}.${split}${arm === "live" ? "" : `.arm-${arm}`}`;

/** The comparison whose runs anyone can open, question by question: the dev one, when its traces are public. Held-out runs are never listed. */
export const openRuns = (dataset: string): (Comparison & { questions: Question[] }) | null =>
  (evidence.comparisons.find((c) => c.dataset === dataset && c.split === "dev" && (c.questions?.length ?? 0) > 0) as
    | (Comparison & { questions: Question[] })
    | undefined) ?? null;

/** The comparison a page shows for a dataset: the held-out one when it has been run, else the dev one. */
export const comparison = (dataset: string): Comparison | null =>
  evidence.comparisons.find((c) => c.dataset === dataset && c.comparable && c.split === "heldout") ??
  evidence.comparisons.find((c) => c.dataset === dataset && c.comparable) ??
  null;
export const dataset = (name: string): Dataset | null => evidence.datasets.find((d) => d.name === name) ?? null;

export const MODELS: Record<string, string> = {
  "claude-haiku-5-5": "Claude Haiku 5.5",
  "claude-sonnet-5-5": "Claude Sonnet 5.5",
  "nemotron-3-super": "Nemotron 3 Super",
};
export const modelName = (id: string | null | undefined) => (id && MODELS[id]) || id || "an unnamed model";
/** The arm's name for the table head: its model, and where it runs. */
export const armName = (arm: Arm) => `${modelName(arm.model_id)}${arm.provider.startsWith("local") ? " (local)" : " (API)"}`;
/** The arm's short name inside a sentence. */
export const armShort = (arm: Arm) => modelName(arm.model_id).replace(/^Claude /, "").replace(/ 5\.5$/, " 5.5");

export const MEASURES: Record<string, { name: string; what: string }> = {
  answer_correct: { name: "Right answers", what: "The answer states what the notes state." },
  declined: { name: "Declines cleanly", what: "Pressed for what the notes do not say, it says so and makes up nothing." },
  number_grounding: { name: "Numbers come from the sources", what: "Every number in the answer is in a passage, a tool result or the question." },
  tool_call_validity: { name: "Well-formed tool calls", what: "The tool is one the agent has and its arguments parse." },
};
export const measureName = (evaluator: string) => MEASURES[evaluator]?.name ?? evaluator.replace(/_/g, " ");

// ---- saying a number ----

const dash = "–";
export const pct = (x: number) => `${Math.round(x * 100)}%`;
export const secs = (x: number) => `${x < 10 ? x.toFixed(1) : Math.round(x).toLocaleString("en-US")} s`;
export const bare = (x: number) => (x < 10 ? x.toFixed(1) : Math.round(x).toLocaleString("en-US"));
export const tokens = (x: number) => (x >= 1000 ? `${(x / 1000).toFixed(1)}K` : String(Math.round(x)));
export const score = (x: number) => x.toFixed(2);
export const day = (iso: string) => iso.slice(0, 10);
export const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "12 of 16", or the percent with its interval for a rate over enough questions, or nothing for a number not run. */
export function said(n: Num | null): string {
  if (!n) return "not run yet";
  if (n.display === "count" && n.count) return `${n.count.passed} of ${n.count.of}`;
  if (n.value === null) return "not shown";
  const ci = n.ci ? ` (${Math.round(n.ci.low * 100)}${dash}${Math.round(n.ci.high * 100)}%)` : "";
  return `${pct(n.value)}${ci}`;
}
/** A score between 0 and 1 (a rank score), as a decimal with its interval. */
export function saidScore(n: Num | null): string {
  if (!n || n.value === null) return "not run yet";
  return `${score(n.value)}${n.ci ? ` (${score(n.ci.low)}${dash}${score(n.ci.high)})` : ""}`;
}
/** Seconds with the interval of the percentile. */
export function saidSeconds(n: Num | null): string {
  if (!n || n.value === null) return "not run yet";
  return `${secs(n.value)}${n.ci ? ` (${bare(n.ci.low)}${dash}${bare(n.ci.high)})` : ""}`;
}
export const saidTokens = (n: Num | null) => (n && n.value !== null ? tokens(n.value) : "not run yet");
/** What an answer cost: dollars per 1,000 answered questions at list price, or no cash for a local model. */
export function saidCost(arm: Arm): string {
  if (!arm.cost) return "not priced";
  return arm.cost.usd_per_answered === 0 ? "$0 in cash" : `$${(arm.cost.usd_per_answered * 1000).toFixed(2)} per 1,000 answers`;
}
export const saidP = (p: number) => (p >= 0.995 ? "1.0" : p < 0.001 ? "under 0.001" : p.toFixed(2));
/** The gap between two arms' times, paired by question, with its interval: who was faster and by how much. */
export function saidGap(gap: Gap | undefined, a: Arm, b: Arm): string {
  if (!gap) return "";
  if (gap.leader === null) return "no clear gap";
  const [lo, hi] = [Math.abs(gap.ci.low), Math.abs(gap.ci.high)].sort((x, y) => x - y);
  return `${armShort(gap.diff < 0 ? a : b)} faster by ${bare(Math.abs(gap.diff))} s (${bare(lo)}${dash}${bare(hi)})`;
}
/** A count, and the rate it makes with its interval when there are questions enough for one: "43 of 46 (93%, 83-98%)". */
export function saidBoth(n: Num | null): string {
  if (!n) return "not run yet";
  if (!n.count) return said(n);
  if (n.display !== "rate" || n.value === null) return `${n.count.passed} of ${n.count.of}`;
  const ci = n.ci ? `, ${Math.round(n.ci.low * 100)}${dash}${Math.round(n.ci.high * 100)}%` : "";
  return `${n.count.passed} of ${n.count.of} (${pct(n.value)}${ci})`;
}
