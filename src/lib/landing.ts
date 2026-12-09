// The landing's copy that both the server-rendered markup and the page script (scripts/landing.ts) use. It is the
// design's logic class (Portfolio page-html/Main.dc.html, renderVals) word for word, so each string lives once.

// What the chat suggests, by what the visitor is looking at: the key an "Ask about this" button sends (data-ask), the
// label the chat shows after "About:", and the questions it offers. "" is no context.
export const CONTEXTS: Record<string, { label: string; q: string[] }> = {
  "": { label: "", q: ["What did you build at McKinsey?", "How is the harness kept safe?", "Could this run in our cloud?"] },
  exp: { label: "Experience", q: ["What did you own at McKinsey?", "How did the audit office reach FedRAMP High?"] },
  cases: { label: "Case studies", q: ["Which of these is closest to our stack?", "How would the harness move to AWS or Azure?"] },
  model: { label: "Quantlay model", q: ["What is the Quantlay model made of?", "How is the Quantlay model tested?", "What is still in progress?"] },
  n1: { label: "Note 1. The front door", q: ["How does the server scale out?", "Why one A2A card instead of many?"] },
  n2: { label: "Note 2. An SDK that infra owns", q: ["What can a team change, and what can’t it?", "How does a typed call read log probabilities?"] },
  n3: { label: "Note 3. One request, end to end", q: ["What happens when the law gate blocks a request?", "How is each step streamed?"] },
  n4: { label: "Note 4. Sandboxes and policy", q: ["What happens when a sandbox hits its cap?", "Who answers an interrupt_on request?"] },
  n5: { label: "Note 5. Storage by path", q: ["Why route storage by path?", "What lives in pgvector and what in PostgresStore?"] },
  n6: { label: "Note 6. Tested, traced, shipped", q: ["What does the tuning loop produce?", "How do you roll back a bad release?"] },
  n7: { label: "Note 7. Decisions and trade-offs", q: ["Why build on Deep Agents?", "What would you change at ten times the load?"] },
};

// Not the design's: what Ask is told the visitor is looking at (lib/ask-notes.ts LOOKING, the places it knows), from the
// chat's context. The notes (n1 to n7) are the harness's write-ups, so they are "the harness"; the rest of the page is the
// landing, which /build's Ask calls "the site plan" (the first of LOOKING; the test keeps the two the same).
export const DEFAULT_LOOKING = "the site plan";
export const lookingFor = (ctx: string): string => (/^n[1-9]$/.test(ctx) && ctx in CONTEXTS ? "the harness" : DEFAULT_LOOKING);

// The cover's toggle, in each state: its label, and the line of help under it.
export const VERIFY = {
  off: {
    label: "Show only what you can check",
    help: "Separates links to live work from claims you would take on my word.",
  },
  on: {
    label: "Show everything",
    help: "Highlighted: opens the live work. Dimmed: my word for now.",
  },
} as const;
