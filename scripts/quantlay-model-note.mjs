#!/usr/bin/env node
// Writes corpus/quantlay/model.md, the note Ask answers the Quantlay model chapter's questions from, out of the same three
// files that draw the chapter (src/data/quantlay-model/: views, results, proof), so a number changes in one place.
//
//   node scripts/quantlay-model-note.mjs           write the note
//   node scripts/quantlay-model-note.mjs --check   fail if the note on disk is not what the files give (npm run check runs it)
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (name) => JSON.parse(readFileSync(join(root, "src/data/quantlay-model", name), "utf8"));
const views = read("views.json").views;
const results = read("results.json");
const proof = read("proof.json");
const OUT = join(root, "corpus/quantlay/model.md");

const view = (id) => views.find((v) => v.id === id);
const boxes = (v) => v.tiers.flatMap((t) => t.nodes ?? []);
const share = (loss, base) => (((base - loss) / base) * 100).toFixed(0); // how much lower `loss` is than `base`, in percent
const worse = (loss, base) => (((loss - base) / base) * 100).toFixed(0); // how much higher `loss` is than `base`, in percent
const row = (key) => results.rows.find((r) => r.key === key);

// The model map's boxes, each with what it opens; boxes that open the same words are named together.
function mapSection() {
  const out = [];
  const seen = new Map();
  for (const n of boxes(view("model-map"))) {
    const text = (n.detail ?? []).join(" ");
    if (seen.has(text)) {
      seen.get(text).names.push(n.name);
      continue;
    }
    const entry = { names: [n.name], text, title: n.detailTitle };
    seen.set(text, entry);
    out.push(entry);
  }
  return out.map((e) => `- **${e.title ?? e.names[0]}**${e.title ? ` (${e.names.join(", ")})` : ""}. ${e.text}`).join("\n");
}

const graph = row("graph");
const kumo = row("kumo");
const pool = row("pool");
const graphRaw = row("graph-raw");
const matchups = view("unit-matchups");
const live = view("live-loop");
const outcomes = view("outcomes");

const note = `# Quantlay model: from players to one game

One model per outcome, all reading the same 8,192 simulated games, so player and team forecasts agree. Football is the test bed; the methods are the ones Leo used with data scientists at McKinsey. The chapter closes on a replay of one real drive, New York at Dallas in 2025: from each snap the model runs the rest of the game 96 times, and Dallas's chance of winning and the spread of final scores shift as the drive goes on. This note says what the "From players to one game" chapter of the portfolio says: what the model is made of, how it was tested, and what is still in progress.

## What the model is made of

Every forecast reads the same 8,192 simulated games per matchup. The boxes of the model map, top to bottom:

${mapSection()}

## How it was tested

${results.title}. ${results.subtitle}. ${results.caveat}

${results.rows.map((r) => `- ${r.model}: ${r.loss.toFixed(3)}`).join("\n")}

The graph network (${graph.loss.toFixed(3)}) had ${share(graph.loss, kumo.loss)}% lower error than Kumo-Tabular alone (${kumo.loss.toFixed(3)}) and ${share(graph.loss, pool.loss)}% lower error than averaging player profiles (${pool.loss.toFixed(3)}), on ${results.games} games held back from training. ${results.summary} Adding 476 raw measures made the graph about ${worse(graphRaw.loss, graph.loss)}% worse (${graphRaw.loss.toFixed(3)}), and the chapter shows that result because one that did not help is part of the case. The test: ${results.source}.

${matchups.tab}: ${matchups.status.toLowerCase()}. ${matchups.detail.join(" ")} ${matchups.footnote}

## What is still in progress

- **${live.tab}** (${live.status.toLowerCase()}). ${live.detail.join(" ")}
- **${outcomes.tab}** (${outcomes.status.toLowerCase()}). ${outcomes.detail.join(" ")}

The chapter draws the boxes that are still in progress with a dashed outline and names the status in words beside the switcher.

## What to check

Each claim names where Leo can open it in an interview.

${proof.cards.map((c) => `- **${c.name}**: ${c.claim}. ${c.number} ${c.unit}. How to check: ${c.check}.`).join("\n")}

Where each fact comes from. ${proof.readOn}

${proof.sources.map((s) => `- ${s.fact}: ${s.where}.`).join("\n")}

## What the chapter leaves out

It makes no claims about odds, prices or market results, and it does not show the production model's 2025 validation numbers. Quantlay is work from Leo's development lab, not a business.
`;

if (process.argv.includes("--check")) {
  let disk = "";
  try {
    disk = readFileSync(OUT, "utf8");
  } catch {}
  if (disk !== note) {
    console.error("corpus/quantlay/model.md is out of date with src/data/quantlay-model/. Run: node scripts/quantlay-model-note.mjs");
    process.exit(1);
  }
  console.log("corpus/quantlay/model.md matches src/data/quantlay-model/");
} else {
  writeFileSync(OUT, note);
  console.log(`wrote ${OUT}`);
}
