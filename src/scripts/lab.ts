// The Lab page (pages/lab.astro): recorded runs at once, live runs through /api/lab, the serving numbers from
// /api/lab/sparks. Everything a model or the corpus wrote goes onto the page with textContent, never as HTML.
import type { RunSummary, Arm } from "../lib/lab/collector";
import type { Retrieved } from "../lib/lab/retrieval";
import { readSse } from "../lib/lab/sse";
import { turnstileSolver } from "./turnstile-widget";

type Recorded = { captured_at: string; questions: { id: string; question: string; tag: string; haiku: RunSummary & { recorded_at: string }; super: RunSummary & { recorded_at: string } }[] };
type Status = {
  live: boolean; turnstile: { site_key: string } | null; max_chars: number;
  haiku?: { state: "open" | "capped" | "unavailable"; spent_usd: number | null; daily_usd: number; notice: string | null };
  session?: { expires_at: number; pairs_left: number } | null;
};
type Spark = { id: string; label: string; unit: string; note: string; value: number | null; series: number[] | null };
// A run as far as it has come: the summary's fields as they arrive.
type Live = { arm: Arm; agent: string } & { [K in keyof RunSummary]?: RunSummary[K] };

const ARMS: Arm[] = ["haiku", "super"];
const root = document.querySelector<HTMLElement>("#lab-ask");
if (root) void start();

// ---- small helpers -------------------------------------------------------------------------------------------------

type Kid = Node | string | null | undefined | false;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  for (const kid of kids) if (kid) node.append(kid);
  return node;
}
const q = <T extends HTMLElement>(sel: string, from: ParentNode = document) => from.querySelector<T>(sel)!;

const secs = (ms: number | null | undefined) => (ms == null ? "–" : ms < 1000 ? `${Math.round(ms)} ms` : ms < 10_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`);
const compact = (n: number) => (n < 1000 ? String(n) : n < 100_000 ? `${(n / 1000).toFixed(1)}K` : `${Math.round(n / 1000)}K`);
const dollars = (usd: number) => (usd < 0.01 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(3)}`);
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const MOUNTS: Record<string, string> = { "/library/resume/": "The notes (resume)", "/library/resume-docs/": "The project docs (resume-docs)", "/library/resume-archive/": "Earlier versions (resume-archive)" };

// ---- columns -------------------------------------------------------------------------------------------------------

type Col = { root: HTMLElement; badge: HTMLElement; state: HTMLElement; ttft: HTMLElement; total: HTMLElement; tokens: HTMLElement; cost: HTMLElement; answer: HTMLElement; problem: HTMLElement; how: HTMLDetailsElement; body: HTMLElement };
const cols = {} as Record<Arm, Col>;
for (const arm of ARMS) {
  const r = q<HTMLElement>(`.lab-col[data-arm="${arm}"]`);
  cols[arm] = {
    root: r, badge: q("[data-badge]", r), state: q("[data-state]", r), ttft: q('[data-stat="ttft"]', r), total: q('[data-stat="total"]', r),
    tokens: q('[data-stat="tokens"]', r), cost: q('[data-stat="cost"]', r), answer: q("[data-answer]", r), problem: q("[data-problem]", r),
    how: q<HTMLDetailsElement>("[data-how]", r), body: q("[data-how-body]", r),
  };
}

function stat(node: HTMLElement, text: string, sub?: string) {
  node.textContent = text;
  if (sub) node.append(el("small", {}, sub));
}

function badge(col: Col, text: string | null) {
  col.badge.hidden = !text;
  col.badge.textContent = text ?? "";
}

function clear(col: Col, state = "") {
  col.state.textContent = state;
  for (const n of [col.ttft, col.total, col.tokens, col.cost]) stat(n, "–");
  col.answer.textContent = "";
  col.answer.classList.add("is-empty");
  col.problem.hidden = true;
  col.body.replaceChildren();
  col.how.open = false;
}

function setAnswer(col: Col, text: string, placeholder = "") {
  col.answer.textContent = text || placeholder;
  col.answer.classList.toggle("is-empty", !text);
}

function showStats(col: Col, s: Live) {
  const t = s.timing, u = s.usage;
  stat(col.ttft, secs(t?.ttft_ms), t?.queue_ms != null && t.queue_ms >= 2000 ? `${secs(t.queue_ms)} of it waiting for a model slot` : undefined);
  stat(col.total, secs(t?.total_ms));
  if (u) {
    const cached = u.cache_read_tokens ? `${compact(u.cache_read_tokens)} read from the cache` : u.cache_write_5m_tokens ? `${compact(u.cache_write_5m_tokens)} written to the cache` : undefined;
    const node = col.tokens;
    stat(node, `${compact(u.input_tokens)} in, ${compact(u.output_tokens)} out`, cached);
    node.title = `${u.input_tokens.toLocaleString("en-US")} prompt tokens (${u.cache_read_tokens.toLocaleString("en-US")} read from the cache, ${(u.cache_write_5m_tokens + u.cache_write_1h_tokens).toLocaleString("en-US")} written to it), ${u.output_tokens.toLocaleString("en-US")} output tokens, ${u.reasoning_tokens.toLocaleString("en-US")} of them reasoning, over ${u.model_calls} model call${u.model_calls === 1 ? "" : "s"}.`;
  }
  if (s.local) stat(col.cost, "$0, local", "Super runs on Leo’s own GPU");
  else if (typeof s.cost_usd === "number") stat(col.cost, dollars(s.cost_usd), `${u?.model_calls ?? 0} model call${u?.model_calls === 1 ? "" : "s"}, at Haiku’s prices`);
  else stat(col.cost, "–");
}

// ---- the "How it was answered" panel ---------------------------------------------------------------------------------

function pre(text: string) {
  return el("pre", {}, text);
}

function retrievedSection(r: Retrieved | null | undefined): Node[] {
  const out: Node[] = [el("h4", {}, "Retrieved before the model answered")];
  if (!r || !r.mounts.length) return [...out, el("p", {}, "Nothing: no passage was put in front of the model.")];
  out.push(el("p", {}, "The agent server searched the notes and the project docs for the question and put these passages, whole, in front of the model before its first call."));
  for (const m of r.mounts) {
    const box = el("div", { class: "lab-mount" }, el("h5", {}, `${MOUNTS[m.mount] ?? m.mount}: ${m.passages.length} passage${m.passages.length === 1 ? "" : "s"}`));
    for (const p of m.passages) {
      const where = [p.path, p.lines ? `lines ${p.lines}` : null, p.as_of ? `as of ${p.as_of}` : null].filter(Boolean).join(", ");
      box.append(el("details", { class: "lab-pass" }, el("summary", {}, p.title, el("span", { class: "where" }, ` (${where})`)), pre(p.text)));
    }
    out.push(box);
  }
  return out;
}

function toolsSection(s: Live): Node[] {
  const calls = s.tool_calls ?? [];
  const out: Node[] = [el("h4", {}, "Tool calls")];
  if (!calls.length) return [...out, el("p", {}, "None. The passages put in front of the model were enough, so it answered without calling a tool.")];
  for (const c of calls) {
    const box = el("div", { class: "lab-tool" }, el("b", {}, c.name), c.status ? ` (${c.status})` : "", pre(JSON.stringify(c.args, null, 2)));
    box.append(c.result === null ? el("p", { class: "foot" }, "No result came back before the run stopped.") : el("details", { class: "lab-result" }, el("summary", {}, `Result, ${c.result.length.toLocaleString("en-US")} characters`), pre(c.result)));
    out.push(box);
  }
  return out;
}

function stepsSection(s: Live): Node[] {
  const steps = (s.steps ?? []).filter((x) => x.kind === "model");
  if (!steps.length) return [];
  const rows = steps.map((x, i) => {
    const u = x.kind === "model" ? x.usage : null;
    return el("tr", {},
      el("td", {}, String(i + 1)), el("td", { class: "w" }, u ? u.input_tokens.toLocaleString("en-US") : "–"), el("td", { class: "w" }, u ? u.cache_read_tokens.toLocaleString("en-US") : "–"),
      el("td", { class: "w" }, u ? u.output_tokens.toLocaleString("en-US") : "–"), el("td", { class: "w" }, x.kind === "model" && x.cost_usd !== null ? dollars(x.cost_usd) : s.local ? "$0" : "–"),
      el("td", { class: "w" }, x.kind === "model" ? (x.tools.length ? x.tools.join(", ") : x.stop ?? "–") : ""));
  });
  const head = el("tr", {}, ...["Call", "Prompt tokens", "From cache", "Output tokens", "Cost", "Ended with"].map((h) => el("th", { scope: "col" }, h)));
  return [el("h4", {}, "Model calls"), el("div", { class: "sheet scroll lab-steps" }, el("table", { class: "tbl" }, el("thead", {}, head), el("tbody", {}, ...rows)))];
}

function showHow(col: Col, s: Live) {
  const t = s.timing;
  const dl = el("dl", { class: "lab-kv" });
  const add = (k: string, v: string | Node | null | undefined) => v && dl.append(el("dt", {}, k), el("dd", {}, v));
  add("Agent", s.agent ?? null);
  add("Model", s.model ?? null);
  add("Status", s.status ? `${s.status}${s.limit ? ` (${s.limit})` : ""}` : null);
  add("Run id", s.run_id ? el("code", {}, s.run_id) : null);
  add("Trace id", s.trace_id ? el("code", {}, s.trace_id) : null);
  if (t?.queue_ms != null) add("Waited to start", secs(t.queue_ms));
  if (t?.retrieval_ms != null) add("Retrieval", secs(t.retrieval_ms));
  if (t?.first_text_ms != null) add("First word of the answer", secs(t.first_text_ms));
  const body: Node[] = [
    el("h4", {}, "The run"), dl,
    el("p", { class: "foot" }, "Every run is traced in Leo’s Langfuse under the trace id, which is the run id hashed. The trace is behind his sign-in."),
    ...retrievedSection(s.retrieved), ...toolsSection(s), ...stepsSection(s),
  ];
  col.body.replaceChildren(...body);
}

function showSummary(col: Col, s: RunSummary, label: string, fallbackId: string | null) {
  badge(col, label);
  col.state.textContent = "";
  showStats(col, s);
  setAnswer(col, s.answer, "No answer came back.");
  showHow(col, s);
  const stopped = s.status !== "success";
  col.problem.hidden = !stopped;
  col.problem.replaceChildren();
  if (stopped) {
    col.problem.append(s.error ?? "The run stopped before it finished.");
    if (fallbackId) {
      const more = el("button", { class: "btn2", type: "button", style: "margin:8px 0 0 8px" }, "Show a recorded run");
      more.addEventListener("click", () => showRecorded(fallbackId));
      col.problem.append(" ", more);
    }
  }
}

// ---- state ---------------------------------------------------------------------------------------------------------

let recorded: Recorded | null = null;
let status: Status = { live: false, turnstile: null, max_chars: 500 };
let selected: string | null = null;
let running: AbortController | null = null;
let ticking: ReturnType<typeof setInterval> | undefined;

const form = q<HTMLFormElement>("[data-form]");
const input = q<HTMLInputElement>("#lab-question");
const runButton = q<HTMLButtonElement>("[data-run]");
const stopButton = q<HTMLButtonElement>("[data-stop]");
const statusLine = q("[data-status]");
const notices = q("[data-notices]");
const source = q("[data-source]");
const counter = q("[data-count]");
const budget = q("[data-budget]");
const buttons = [...document.querySelectorAll<HTMLButtonElement>("[data-q]")];

const say = (text: string) => (statusLine.textContent = text);
function setNotices(list: string[]) {
  notices.replaceChildren(...list.map((m) => el("p", { class: "lab-notice" }, m)));
}
function idFor(question: string) {
  return recorded?.questions.find((x) => x.question === question.trim())?.id ?? null;
}
function select(id: string | null) {
  selected = id;
  for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset.q === id));
}

function showRecorded(id: string, note?: string) {
  const item = recorded?.questions.find((x) => x.id === id);
  if (!item) return;
  select(id);
  input.value = item.question;
  counter.textContent = `${item.question.length} / ${status.max_chars}`;
  for (const arm of ARMS) showSummary(cols[arm], item[arm], `Recorded ${day(item[arm].recorded_at)}`, null);
  source.textContent = `${note ? note + " " : ""}Showing a recorded run of this question: a real run of each arm on ${day(item.haiku.recorded_at)}, with its original timings. It costs nothing and needs no server.`;
}

// ---- live runs -----------------------------------------------------------------------------------------------------

const solve = turnstileSolver(() => q("[data-turnstile]"), "lab");

async function turnstileToken(): Promise<string> {
  if (!status.turnstile) throw new Error("Live runs are off right now.");
  return solve(status.turnstile.site_key);
}

const hasSession = () => !!status.session && status.session.expires_at * 1000 > Date.now() + 30_000 && status.session.pairs_left > 0;

async function ensureSession(force = false) {
  if (!force && hasSession()) return;
  say("Checking you’re a person…");
  const token = await turnstileToken();
  const res = await fetch("/api/lab/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ "cf-turnstile-response": token }) });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.message ?? "I couldn’t confirm you’re a person. Try again.");
  status.session = { expires_at: body.expires_at, pairs_left: body.pairs_left };
}

async function refreshStatus() {
  try {
    const res = await fetch("/api/lab", { headers: { accept: "application/json" } });
    if (res.ok) status = await res.json();
  } catch { /* the page works without it: recorded runs only */ }
  runButton.disabled = !!running;
  const h = status.haiku;
  const used = h && h.spent_usd !== null ? `Haiku’s budget for live runs today: $${h.spent_usd.toFixed(2)} of $${h.daily_usd} used. It starts over at 00:00 UTC.` : "";
  budget.textContent = !status.live || !h ? "" : h.state === "open" ? used : h.state === "capped" ? `Haiku’s budget for live runs today ($${h.daily_usd}) is used up.` : "Haiku is paused: the spend counter can’t be read.";
  if (!running && h?.notice) setNotices([h.notice]);
}

function waitingText(arm: Arm) {
  return arm === "super" ? "Waiting for a slot on Super’s GPU. The agent server queues a run until Super has room." : "Starting…";
}
const PHASES: Record<string, (arm: Arm) => string> = {
  queued: waitingText, retrieving: () => "Retrieving passages from the notes and project docs…", thinking: () => "Thinking…", tool: () => "Calling a tool…", answering: () => "Answering…",
};

async function runLive(question: string) {
  if (running) return;
  const fallbackId = idFor(question) ?? selected ?? recorded?.questions[0]?.id ?? null;
  if (!status.live) {
    say("Live runs are off right now. Here is a recorded run.");
    if (fallbackId) showRecorded(fallbackId);
    return;
  }
  const control = new AbortController();
  running = control;
  runButton.disabled = true;
  stopButton.hidden = false;
  setNotices([]);
  select(idFor(question));
  source.textContent = "Running live. The times below are this run’s own.";
  for (const arm of ARMS) { clear(cols[arm], waitingText(arm)); badge(cols[arm], "Live"); }
  const started = performance.now();
  const done = new Set<Arm>();
  const partial: Record<Arm, Live> = { haiku: { arm: "haiku", agent: "resume-ask-eval-haiku", tool_calls: [], retrieved: null }, super: { arm: "super", agent: "resume-ask-eval-super", tool_calls: [], retrieved: null } };
  const text: Record<Arm, string> = { haiku: "", super: "" };
  clearInterval(ticking);
  ticking = setInterval(() => { for (const arm of ARMS) if (!done.has(arm)) cols[arm].total.textContent = secs(performance.now() - started); }, 200);

  const fallbackFor = (arm: Arm, message: string) => {
    const item = recorded?.questions.find((x) => x.id === fallbackId);
    if (!item) { cols[arm].state.textContent = message; return; }
    const same = item.question === question.trim();
    showSummary(cols[arm], item[arm], `Recorded ${day(item[arm].recorded_at)}`, null);
    cols[arm].state.textContent = `${message}${same ? "" : ` This is a recorded run of a different question: “${item.question}”`}`;
  };

  try {
    let res = await post(question, control.signal);
    if (res.status === 401) { await ensureSession(true); res = await post(question, control.signal); }
    if (!res.ok || !res.body) {
      const body = await res.json().catch(() => null);
      const message = body?.message ?? "The Lab couldn’t run that.";
      say(`${message}${fallbackId ? " Here is a recorded run." : ""}`);
      for (const arm of ARMS) fallbackFor(arm, message);
      if (res.status === 429 || res.status === 401) await refreshStatus();
      return;
    }
    say("");
    for await (const ev of readSse(res.body)) {
      let d: any; try { d = JSON.parse(ev.data); } catch { continue; } // eslint-disable-line @typescript-eslint/no-explicit-any
      const arm: Arm | undefined = d?.arm;
      const col = arm ? cols[arm] : null;
      if (ev.event === "plan") {
        setNotices((d.notices ?? []).map((n: { message: string }) => n.message));
        const why: Record<string, string> = {
          capped: "Haiku’s budget for today is used up, so it didn’t run for this question.",
          unavailable: "Haiku is paused right now (the spend counter can’t be read), so it didn’t run for this question.",
          busy: "Haiku was busy, so it didn’t run for this question.",
        };
        for (const a of ARMS) if (d.arms[a] !== "live") { done.add(a); fallbackFor(a, why[d.arms[a]] ?? `${a === "haiku" ? "Haiku" : "Super"} didn’t run for this question.`); }
      } else if (ev.event === "queued" && col) {
        col.state.textContent = `Waiting for a slot on Super’s GPU (place ${d.position} in line, up to ${Math.round(d.wait_ms / 1000)} s).`;
      } else if (ev.event === "start" && arm) {
        partial[arm].run_id = d.run_id;
        col!.state.textContent = waitingText(arm);
      } else if (ev.event === "phase" && arm && !done.has(arm)) {
        col!.state.textContent = PHASES[d.phase]?.(arm) ?? "";
        if (d.phase === "thinking" && cols[arm].ttft.textContent === "–") cols[arm].ttft.textContent = secs(performance.now() - started);
      } else if (ev.event === "token" && arm) {
        text[arm] += d.text;
        setAnswer(cols[arm], text[arm]);
        if (cols[arm].ttft.textContent === "–") cols[arm].ttft.textContent = secs(performance.now() - started);
      } else if (ev.event === "retrieved" && arm) {
        partial[arm].retrieved = d.retrieved;
        showHow(cols[arm], partial[arm]);
      } else if (ev.event === "tool" && arm) {
        partial[arm].tool_calls!.push({ id: d.call.id, name: d.call.name, args: d.call.args, result: null, status: null });
        showHow(cols[arm], partial[arm]);
      } else if (ev.event === "tool_result" && arm) {
        const c = partial[arm].tool_calls!.find((t) => t.id === d.id);
        if (c) { c.result = d.result; c.status = d.status; showHow(cols[arm], partial[arm]); }
      } else if (ev.event === "done" && arm) {
        done.add(arm);
        showSummary(cols[arm], d.summary, "Live", d.summary.status === "success" ? null : fallbackId);
      } else if (ev.event === "fallback" && arm) {
        done.add(arm);
        fallbackFor(arm, d.message);
      }
    }
  } catch (e) {
    if (control.signal.aborted) say("Stopped. The runs were cancelled on the server.");
    else {
      say(`${(e as Error).message || "I couldn’t reach the server."}${fallbackId ? " Here is a recorded run." : ""}`);
      if (fallbackId) for (const arm of ARMS) if (!done.has(arm)) fallbackFor(arm, (e as Error).message || "The live run didn’t finish.");
    }
  } finally {
    clearInterval(ticking);
    if (!control.signal.aborted && [...done].length) source.textContent = "A live run of your question: the times are this run’s own. Pick a question above to see a recorded run again.";
    running = null;
    stopButton.hidden = true;
    for (const arm of ARMS) if (!done.has(arm) && cols[arm].answer.classList.contains("is-empty") && control.signal.aborted) cols[arm].state.textContent = "Stopped.";
    await refreshStatus();
  }
}

function post(question: string, signal: AbortSignal) {
  return fetch("/api/lab/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question }), signal });
}

// ---- the serving numbers -------------------------------------------------------------------------------------------

const sparks = q("[data-sparks]");
function sparkNumber(t: Spark) {
  if (t.value === null) return "–";
  if (t.unit === "") return Math.round(t.value).toLocaleString("en-US");
  return t.value >= 100 ? Math.round(t.value).toLocaleString("en-US") : t.value.toFixed(1);
}
function line(series: number[]) {
  const lo = Math.min(...series), hi = Math.max(...series), span = hi - lo || 1;
  const pts = series.map((v, i) => `${((i / (series.length - 1)) * 100).toFixed(1)},${(26 - ((v - lo) / span) * 24).toFixed(1)}`).join(" ");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 100 28");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "the last 24 hours");
  const poly = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
  poly.setAttribute("points", pts);
  svg.append(poly);
  return svg;
}
async function loadSparks() {
  if (document.visibilityState !== "visible") return;
  try {
    const res = await fetch("/api/lab/sparks", { headers: { accept: "application/json" } });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.tiles) throw new Error(body?.message ?? "no numbers");
    sparks.replaceChildren(...(body.tiles as Spark[]).map((t) => el("div", { class: "lab-tile" },
      el("div", { class: "cap" }, t.label),
      el("div", { class: "num" }, sparkNumber(t), t.unit && t.value !== null ? el("small", {}, t.unit) : null),
      t.series ? line(t.series) : null,
      el("p", { class: "foot" }, t.note))));
  } catch {
    sparks.replaceChildren(el("p", { class: "foot" }, "The serving numbers aren’t available right now."));
  }
}

// ---- start ---------------------------------------------------------------------------------------------------------

async function start() {
  const [data] = await Promise.all([fetch("/lab/recorded.json").then((r) => r.json() as Promise<Recorded>).catch(() => null), refreshStatus()]);
  recorded = data;
  input.maxLength = status.max_chars;
  if (recorded) {
    for (const b of buttons) b.addEventListener("click", () => { if (!running) { say(""); setNotices([]); showRecorded(b.dataset.q!); } });
    showRecorded(recorded.questions[0].id);
  } else {
    source.textContent = "The recorded runs didn’t load.";
  }
  if (!status.live) say("Live runs are off right now. The recorded runs are real runs of the same two agents.");
  input.addEventListener("input", () => {
    counter.textContent = `${input.value.length} / ${status.max_chars}`;
    select(idFor(input.value));
  });
  stopButton.addEventListener("click", () => running?.abort());
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const question = input.value.trim();
    if (!question) return say("Type a question, or pick one above.");
    void runLive(question);
  });
  void loadSparks();
  setInterval(() => void loadSparks(), 30_000);
}
