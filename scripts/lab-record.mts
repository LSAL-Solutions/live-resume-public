// Build the Lab's recorded runs (src/data/lab-recorded.json) from raw captures (scripts/lab_capture.py). The captures are
// read with the same reader the live Lab uses (src/lib/lab/collector.ts), so a recorded run has the shape of a live one.
//
//   node scripts/lab-record.mts /path/to/raw  [out.json]
//
// The six questions, in the order the page shows them, are listed below: a short tag says what each shows.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { RunCollector, type Arm, type RunSummary } from "../src/lib/lab/collector.ts";
import { DEFAULTS } from "../src/lib/lab/lab.ts";

export const QUESTIONS = [
  { id: "sandbox-memory", question: "How much memory does one sandbox get?", tag: "A number from the notes" },
  { id: "model-router", question: "What chooses the model for each call?", tag: "How the harness works" },
  { id: "quantlay-paths", question: "How many simulated paths does each Quantlay game get?", tag: "A number about Quantlay" },
  { id: "team-isolation", question: "How does the harness keep one team's data from another's?", tag: "A longer answer" },
  { id: "quantlay-accuracy", question: "How accurate have Quantlay's forecasts been this season?", tag: "What it won't make up" },
  { id: "earlier-wording", question: "How much memory did a sandbox get in the earlier wording?", tag: "Tool calls that find nothing" },
] as const;

type Raw = { arm: Arm; question: string; captured_at: string; thread_id: string; total_s: number; events: { t: number; event: string; data: string }[] };

const slug = (question: string) => createHash("sha256").update(question).digest("hex").slice(0, 10);

function summarize(raw: Raw): RunSummary & { recorded_at: string } {
  const run = new RunCollector(raw.arm, raw.question, DEFAULTS.limits);
  for (const e of raw.events) run.push({ event: e.event, data: e.data }, Math.round(e.t * 1000));
  const breach = run.breach();
  if (breach) console.error(`warning: ${raw.arm} "${raw.question}" passes a live cap (${breach.detail}); live, the Lab would stop it`);
  const errored = raw.events.some((e) => e.event === "error");
  return { ...run.summary(errored ? "error" : "success", Math.round(raw.total_s * 1000)), recorded_at: raw.captured_at };
}

const [dir, out = new URL("../src/data/lab-recorded.json", import.meta.url).pathname] = process.argv.slice(2);
if (!dir) throw new Error("usage: node scripts/lab-record.mts <raw dir> [out.json]");
const questions = QUESTIONS.map((q) => {
  const read = (arm: Arm) => summarize(JSON.parse(readFileSync(`${dir}/${slug(q.question)}-${arm}.json`, "utf8")) as Raw);
  return { ...q, haiku: read("haiku"), super: read("super") };
});
const capturedAt = questions.map((q) => q.haiku.recorded_at).sort()[0];
writeFileSync(out, JSON.stringify({
  version: 1,
  captured_at: capturedAt,
  note: "Real runs of resume-ask-eval-haiku and resume-ask-eval-super through the agent server, with the body the Lab sends and each run's own timings.",
  questions,
}) + "\n");
for (const q of questions) {
  const f = (s: RunSummary) => `${s.status} ${(s.timing.total_ms / 1000).toFixed(1)}s ${s.usage.input_tokens}/${s.usage.output_tokens} tok ${s.cost_usd === null ? "$0" : "$" + s.cost_usd} ${s.tool_calls.length} tool calls`;
  console.log(q.id.padEnd(16), "haiku:", f(q.haiku), "|", "super:", f(q.super));
}
