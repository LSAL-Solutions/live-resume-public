// The Quantlay model chapter's content (src/data/quantlay-model/): types, and the few things the markup derives from it.
// One folder feeds the chapter, its chart and Ask's note (scripts/quantlay-model-note.mjs writes corpus/quantlay/model.md
// from the same files), so a number changes in one place.
import viewsFile from "../data/quantlay-model/views.json";
import resultsFile from "../data/quantlay-model/results.json";
import proofFile from "../data/quantlay-model/proof.json";

// built: working in the model. measured: built and scored on games held back from training. in-progress: trained or
// sketched, not in production, drawn with a dashed outline so the state shows in the picture.
export type NodeState = "built" | "measured" | "in-progress";

export type ModelNode = {
  id: string;
  name: string;
  sub?: string[];
  state: NodeState;
  accent?: boolean;
  detailTitle?: string;
  detail?: string[];
};

export type Side = { name: string; members: string };
export type Pair = { id: string; left: Side; right: Side };

export type Tier = {
  id: string;
  group?: string; // a labelled container around the tier's boxes
  layout?: "center";
  cols?: number; // the tier's columns, when they differ from its box count
  kind?: "pairs";
  nodes?: ModelNode[];
  pairs?: Pair[];
  // a dashed connector that stands in for the arrow down: here, back up to the box in column `col` of the tier above
  arrow?: { dir: "up"; dashed: boolean; label: string; col: number };
};

export type View = {
  id: string; // also the URL hash that opens the view
  tab: string;
  status: string | null; // the chip beside the switcher; the model map has none
  title: string;
  columns?: [string, string];
  tiers: Tier[];
  footnote?: string;
  detailTitle?: string;
  detail?: string[]; // the detail every box of the view opens, when the box has none of its own
};

export type ResultRow = { key: string; model: string; loss: number; accent?: boolean };
export type Results = {
  title: string;
  subtitle: string;
  caveat: string;
  summary: string;
  source: string;
  games: number;
  axisMax: number;
  rows: ResultRow[];
};

export type ProofCard = { id: string; name: string; claim: string; number: string; unit: string; check: string };

export const views = viewsFile.views as View[];
export const results = resultsFile as Results;
export const proof = proofFile.cards as ProofCard[];

export const CHAPTER = {
  kicker: "Case study · Quantlay",
  title: "From players to one game",
  dek: "One model per outcome, all reading the same 8,192 simulated games. Football is the test bed; the methods are the ones I used with data scientists at McKinsey.",
  bridge:
    "Hit play and follow one real drive, snap by snap. From each snap the model runs the rest of the game 96 times, so you can watch Dallas's chance of winning, and where the final score might land, shift as the drive goes on.",
  askQuestion: "How is the Quantlay model tested?",
  hint: "Select a box to see what is inside it.",
  // The reveal between the views and the results: two lines that say how the model computes, lit word by word as the
  // visitor scrolls past (scripts/model-chapter.ts). Each line is a fact the chapter already states: the player niches'
  // add and multiply rule, and the population's 8,192 simulated games per matchup.
  tagline: ["Players add into units, and units multiply into teams.", "Then each matchup is simulated 8,192 times."],
  replay: {
    button: "Watch one possession",
    caption:
      "A replay of one finished possession, New York at Dallas in 2025. Each frame simulates the game again from that state. It is descriptive only, and not part of the product.",
  },
} as const;

// A line of copy as its words, for the places that animate word by word (the chapter title, the tagline).
export const wordsOf = (text: string): string[] => text.split(/\s+/).filter(Boolean);

// The order a view assembles in: the model computes top to bottom, so each connector and each tier takes the next number
// (`--i` in the markup) and enters after the one above it. A tier after the first is preceded by its connector.
export function stageOrder(view: View): { arrow: number | null; block: number }[] {
  let next = 0;
  return view.tiers.map((tier, i) => {
    const arrow = tier.arrow || i > 0 ? next++ : null;
    return { arrow, block: next++ };
  });
}

// The question "Ask about this" puts in the composer for a box; a box can set its own.
export const askFor = (name: string): string => `How does “${name}” work in the Quantlay model?`;

// What a box opens: its own detail, or the view's.
export const detailOf = (view: View, node: ModelNode): { title: string; body: string[] } => ({
  title: node.detailTitle ?? node.name,
  body: node.detail ?? view.detail ?? [],
});

export const pairDetail = (view: View): { title: string; body: string[] } => ({
  title: view.detailTitle ?? view.title,
  body: view.detail ?? [],
});

// How wide a bar is, as a share of the axis, which starts at zero.
export const barShare = (loss: number): number => (loss / results.axisMax) * 100;
export const lossText = (loss: number): string => loss.toFixed(3);

const state = (n: ModelNode): string => (n.state === "in-progress" ? " (in progress)" : "");

// The text alternative under each diagram: its boxes and connections in reading order. The boxes are buttons in the same
// order, so the page reads the same way for everyone.
export function readingOrder(view: View): string {
  const parts: string[] = [];
  view.tiers.forEach((tier, i) => {
    if (tier.kind === "pairs") {
      const pairs = (tier.pairs ?? []).map((p) => `${p.left.name} (${p.left.members}) with ${p.right.name} (${p.right.members})`);
      parts.push(`${view.columns?.[0] ?? "Left"} against ${view.columns?.[1] ?? "right"}: ${pairs.join("; ")}.`);
      return;
    }
    const names = (tier.nodes ?? []).map((n) => `${n.name}${state(n)}`).join("; ");
    const lead = i === 0 || tier.arrow ? "" : "Next, ";
    parts.push(`${lead}${tier.group ? `${tier.group}: ` : ""}${names}.`);
    if (tier.arrow) {
      const target = view.tiers[i - 1]?.nodes?.[tier.arrow.col - 1]?.name ?? "the box above";
      const from = tier.nodes?.[tier.arrow.col - 1]?.name ?? "this box";
      parts.push(`${from} connects back to ${target} by a dashed connector: ${tier.arrow.label}.`);
    }
  });
  if (view.footnote) parts.push(view.footnote);
  return parts.join(" ");
}
