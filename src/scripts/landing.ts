// The landing's behaviour: the logic class of Portfolio page-html/Main.dc.html as plain DOM. The page arrives rendered;
// this keeps the six fields of state the design kept and applies them the way its renderVals did.
//
//   verify  the cover's toggle: "Show only what you can check" dims the claims taken on Leo's word (root gets .vf)
//   chat    whether the chat drawer is open (root gets .chat-open, the button hides, the drawer slides in)
//   ctx     what the visitor asked about, from an "Ask about this" button: sets the chip and the suggested questions
//   q       the question being typed
//   thread  the questions sent so far, each with the agent's answer as it streams in (scripts/ask.ts) and, once the run is
//           over, the link to the run's trace in Langfuse when the site has one; the latest link is pinned under the header.
//           An answer the guard refused (limits, lib/ask-guard.ts) is its line, with a way to email Leo, or, for a full
//           conversation, a button that starts a new one
//   lc      the cases figure (one harness, many departments): 0 until it is seen, then run-a / run-b, alternating so
//           Replay restarts it
//
// Like the design's, opening or closing the chat leaves ctx as it was; only an "Ask about this" button or Clear sets it. Not the
// design's: an ask button can also carry a question (data-ask-q), which goes in the composer and stays unsent for the visitor
// to send or change (the Quantlay model chapter's buttons).
import { WAITING, paragraphs, type Help } from "../lib/ask-run";
import { CONTEXTS, VERIFY, lookingFor } from "../lib/landing";
import { ask, forgetThread, prepare, type Turn } from "./ask";

const must = <T extends Element>(selector: string, scope: ParentNode = document): T => {
  const el = scope.querySelector<T>(selector);
  if (!el) throw new Error(`landing: ${selector} is missing from the page`);
  return el;
};

const root = must<HTMLElement>("#top");
const toggle = must<HTMLButtonElement>("[data-verify-toggle]");
const help = must<HTMLElement>("[data-verify-help]");
const figure = must<HTMLElement>("#lc-fig");
const lcEl = must<HTMLElement>("[data-lc]");
const fab = must<HTMLElement>(".fab");
const chat = must<HTMLElement>(".chat");
const body = must<HTMLElement>(".bd", chat);
const tryOne = must<HTMLElement>("[data-chat-try]", body);
const suggestions = must<HTMLElement>(".sugg", body);
const pin = must<HTMLElement>("[data-chat-pin]", chat);
const sendButton = must<HTMLButtonElement>("[data-action=send]", chat);
const input = must<HTMLInputElement>("#chat-q");
const ctxTemplate = must<HTMLTemplateElement>("template[data-chat-ctx]");
const threadTemplate = must<HTMLTemplateElement>("template[data-chat-thread]");

// One question and its answer. "waiting": the agent has not started to answer; "streaming": its answer is coming in; "done":
// the answer is in; "failed": there is no answer, and `a` says why (busy, offline, a limit), with `help` for what to offer beside it.
type Entry = { q: string; a: string; phase: "waiting" | "streaming" | "done" | "failed"; trace: string | null; help: Help | null };

const state = { verify: false, chat: false, ctx: "", q: "", thread: [] as Entry[], lc: 0 };

// Like the design's renderer, write only what changed: a rewrite of identical text would still reflow the page and
// drop a visitor's text selection.
const setText = (el: Element, text: string) => { if (el.textContent !== text) el.textContent = text; };
const setAttr = (el: Element, name: string, value: string) => { if (el.getAttribute(name) !== value) el.setAttribute(name, value); };

let ctxRow: HTMLElement | null = null; // the "About: …" chip, present only while there is a ctx (the design's sc-if)
// What each thread entry has in the drawer (the design's sc-for items): the answer, the trace link under it, and what is offered
// beside a refusal. `nodes` are the entry's own elements in the drawer, so a new conversation can take them out.
type Row = { nodes: Element[]; answer: HTMLElement; trace: HTMLElement; link: HTMLAnchorElement; note: HTMLElement; mail: HTMLElement; again: HTMLElement };
const rows: Row[] = [];

const waiting = (entry: Entry) => entry.phase === "waiting" || entry.phase === "streaming";

// The answer as paragraphs (blank lines between them), each set with textContent: the agent's words are text, never markup.
function showAnswer(el: HTMLElement, entry: Entry): void {
  const lines = entry.phase === "waiting" ? [WAITING] : paragraphs(entry.a);
  el.classList.toggle("wait", entry.phase === "waiting");
  while (el.children.length > lines.length) el.lastElementChild?.remove();
  lines.forEach((line, i) => {
    let p = el.children[i] as HTMLElement | undefined;
    if (!p) {
      p = document.createElement("p");
      el.append(p);
    }
    setText(p, line);
  });
}

function render(): void {
  const { verify, chat: open, ctx, thread, lc } = state;

  root.classList.toggle("vf", verify);
  root.classList.toggle("chat-open", open);
  setAttr(toggle, "aria-pressed", String(verify));
  const copy = verify ? VERIFY.on : VERIFY.off;
  setText(toggle, copy.label);
  setText(help, copy.help);

  fab.classList.toggle("is-hidden", open);
  chat.classList.toggle("is-open", open);
  lcEl.classList.toggle("run-a", lc > 0 && lc % 2 === 1);
  lcEl.classList.toggle("run-b", lc > 0 && lc % 2 === 0);

  const view = CONTEXTS[ctx] || CONTEXTS[""];
  if (ctx && !ctxRow) {
    ctxRow = (ctxTemplate.content.cloneNode(true) as DocumentFragment).firstElementChild as HTMLElement;
    body.insertBefore(ctxRow, tryOne);
  } else if (!ctx && ctxRow) {
    ctxRow.remove();
    ctxRow = null;
  }
  if (ctxRow) setText(must<HTMLElement>("[data-chat-ctx-label]", ctxRow), view.label);

  // The suggestions are reused in place, so a focused one keeps focus when the list changes.
  while (suggestions.children.length > view.q.length) suggestions.lastElementChild?.remove();
  view.q.forEach((text, i) => {
    let button = suggestions.children[i] as HTMLButtonElement | undefined;
    if (!button) {
      button = document.createElement("button");
      button.className = "btn2";
      button.type = "button";
      suggestions.append(button);
    }
    setText(button, text);
  });

  // A visitor reading up the thread is left where they are; one at the foot of it follows the answer down.
  const follow = rows.length < thread.length || body.scrollHeight - body.scrollTop - body.clientHeight < 96;
  while (rows.length < thread.length) {
    const fresh = threadTemplate.content.cloneNode(true) as DocumentFragment;
    must<HTMLElement>(".qb", fresh).textContent = thread[rows.length].q;
    const trace = must<HTMLElement>("[data-chat-trace]", fresh);
    rows.push({
      nodes: [...fresh.children], answer: must<HTMLElement>("[data-chat-answer]", fresh), trace, link: must<HTMLAnchorElement>("a", trace),
      note: must<HTMLElement>("[data-chat-trace-note]", trace), mail: must<HTMLElement>("[data-chat-email]", fresh), again: must<HTMLElement>("[data-chat-fresh]", fresh),
    });
    body.append(fresh);
  }
  const firstTrace = thread.findIndex((entry) => entry.trace);
  thread.forEach((entry, i) => {
    const row = rows[i];
    showAnswer(row.answer, entry);
    row.trace.hidden = !entry.trace;
    if (entry.trace) setAttr(row.link, "href", entry.trace);
    row.note.hidden = i !== firstTrace; // what a trace is, once, beside the first link
    row.mail.hidden = entry.help !== "email";
    row.again.hidden = entry.help !== "fresh";
  });
  const latest = thread.map((entry) => entry.trace).filter(Boolean).pop() ?? null;
  pin.hidden = !latest;
  if (latest) setAttr(must<HTMLAnchorElement>("a", pin), "href", latest);
  if (follow) body.scrollTop = body.scrollHeight;

  // The drawer is a live region; while an answer streams it waits, so a screen reader reads the answer, not every word of it.
  const busy = thread.some(waiting);
  setAttr(body, "aria-busy", String(busy));
  sendButton.disabled = busy;

  if (input.value !== state.q) input.value = state.q;
}

function send(): void {
  const q = state.q.trim();
  if (!q || state.thread.some(waiting)) return; // one question at a time, as /build's Ask does
  const history: Turn[] = state.thread.filter((e) => e.phase === "done").flatMap((e) => [{ role: "user" as const, content: e.q }, { role: "assistant" as const, content: e.a }]);
  const entry: Entry = { q, a: "", phase: "waiting", trace: null, help: null };
  state.thread.push(entry);
  state.q = "";
  render();
  ask(q, {
    looking: lookingFor(state.ctx), history,
    onText: (text) => { entry.a = text; entry.phase = text ? "streaming" : "waiting"; render(); },
  }).then((reply) => {
    entry.a = reply.text;
    entry.trace = reply.trace;
    entry.help = reply.help;
    entry.phase = reply.failed ? "failed" : "done";
    render();
  });
}

// "Start a new conversation": what a full conversation offers. The drawer's questions and answers go, the thread the server
// kept for them is let go (the next question makes a new one), and the question that was refused is back in the composer.
function newConversation(): void {
  if (state.thread.some(waiting)) return;
  const refused = state.thread[state.thread.length - 1];
  for (const row of rows.splice(0)) row.nodes.forEach((node) => node.remove());
  state.thread = [];
  forgetThread();
  if (refused?.phase === "failed" && refused.help === "fresh" && !state.q) state.q = refused.q;
  input.focus(); // the button that was pressed has gone
}

// Opening the chat gets Ask ready (scripts/ask.ts prepare): the bot check runs now, not when the first question is sent.
function openChat(): void {
  state.chat = true;
  prepare();
}

// The open chat dims the page behind it (styles/landing.css); a tap or click on the dimmed page lands on the root itself.

root.addEventListener("click", (event) => {
  const target = event.target as Element;
  if (target === root && state.chat) {
    state.chat = false;
    return render();
  }

  const suggestion = target.closest<HTMLElement>(".sugg > button");
  if (suggestion) {
    state.q = suggestion.textContent ?? "";
    return render();
  }

  const control = target.closest<HTMLElement>("[data-action],[data-ask],[data-verify-toggle]");
  if (!control) return;
  if (control.dataset.ask !== undefined) {
    openChat();
    state.ctx = control.dataset.ask;
    if (control.dataset.askQ !== undefined) state.q = control.dataset.askQ;
  } else if (control.hasAttribute("data-verify-toggle")) {
    state.verify = !state.verify;
  } else {
    switch (control.dataset.action) {
      case "open-chat": openChat(); break;
      case "close-chat": state.chat = false; break;
      case "new-conversation": newConversation(); break;
      case "clear-ctx": state.ctx = ""; break;
      case "replay": state.lc += 1; break;
      case "send": return send();
      default: return;
    }
  }
  render();
});

input.addEventListener("input", () => { state.q = input.value; });
input.addEventListener("keydown", (event) => { if (event.key === "Enter") send(); });

// The iOS apps' TestFlight links. Each [data-testflight="<app>"] holds its link in a template: the Field App's cell says
// "Private iOS app" until then, Axis Learning's and Quantlay's show only their web link. When TestFlight access is switched
// on for an app (the server has the App Store Connect key and that app's group: GET /api/testflight), its element becomes
// the link. Checked here, not at build, so adding the secrets turns them on with no rebuild; if the check fails, nothing changes.
const testflightSlots = [...document.querySelectorAll<HTMLElement>("[data-testflight]")];
if (testflightSlots.length) {
  fetch("/api/testflight", { headers: { accept: "application/json" } })
    .then((res) => (res.ok ? res.json() : null))
    .then((status: { enabled?: boolean; apps?: { id: string }[] } | null) => {
      if (!status?.enabled) return;
      const on = new Set((status.apps ?? []).map((app) => app.id));
      for (const slot of testflightSlots) {
        const link = slot.querySelector<HTMLTemplateElement>("template");
        if (link && on.has(slot.dataset.testflight ?? "")) slot.replaceChildren(link.content.cloneNode(true));
      }
    })
    .catch(() => {});
}

// The figure plays with the scroll where it can. It holds on screen while the visitor scrolls through its track, and the
// scroll runs its animation: forward going down, back going up. Its CSS animations are started once and paused, and the
// scroll sets their clock. On a phone the drawing is wider than the screen, so the same scroll also pans it across,
// following the play from the repos on the left to the decision model on the right and back to the playground.
// Where it can't (reduced motion, a screen too short to hold the drawing, no Web Animations), it plays once when about a
// third of it is on screen, and again on Replay, as the design's did.
const track = must<HTMLElement>("[data-hx-track]");
const stick = must<HTMLElement>(".hx-stick", track);
const view = must<HTMLElement>("[data-hx-view]", track);
const railFill = must<HTMLElement>("[data-hx-fill]", track);
const drawing = must<SVGSVGElement>("svg", lcEl);
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

// Where the pan is (0 = left edge, 1 = right edge) at a point in the play, in seconds: the repos and CI/CD first, then the
// harnesses, then the decision model and its scaling, then back to the fine-tuning playground at the bottom left and the
// adapter it ships.
const PAN: [number, number][] = [[0, 0], [1.5, 0], [4, 0.6], [6.5, 1], [9.6, 1], [10.6, 0], [12.8, 0], [13.8, 0.2]];
const panAt = (t: number): number => {
  for (let i = 1; i < PAN.length; i++) {
    const [t1, f1] = PAN[i], [t0, f0] = PAN[i - 1];
    if (t <= t1) return f0 + ((Math.max(t, t0) - t0) / (t1 - t0)) * (f1 - f0);
  }
  return PAN[PAN.length - 1][1]; // after the last point it holds where the play ended
};
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

type Scrub = { anims: Animation[]; total: number; pan: number; top: number; start: number; length: number };
const PLAY_MS = 17900; // how long the play runs (OneHarness's last animation ends at 13.7s + 4.2s), until it is measured
let scrub: Scrub | null = null;
let laidOut = { w: 0, h: 0 };

function playOnSight(): void {
  scrub = null;
  figure.classList.remove("hx-scrub");
  Object.assign(track.style, { height: "" });
  Object.assign(lcEl.style, { width: "", transform: "" });
  // a play the scroll had paused runs on from where it was
  lcEl.getAnimations?.({ subtree: true }).forEach((a) => a.play());
}

function layout(): void {
  laidOut = { w: window.innerWidth, h: window.innerHeight };
  if (reduceMotion.matches || typeof lcEl.getAnimations !== "function") return playOnSight();

  figure.classList.add("hx-scrub");
  Object.assign(lcEl.style, { width: "", transform: "" });
  track.style.height = "";
  // On a phone "Ask my agent" is a bar across the bottom of the screen; the figure holds in the space above it.
  const bar = fab.offsetWidth > window.innerWidth * 0.8 ? Math.max(0, window.innerHeight - fab.getBoundingClientRect().top + 8) : 0;
  const vh = window.innerHeight - bar;
  const room = view.clientWidth;
  const box = drawing.viewBox.baseVal;
  const ratio = box.width / box.height;
  // At least 720px wide, so its type stays readable; no taller than the screen, less the rail and a margin.
  const width = Math.min(Math.max(room, 720), Math.floor((vh - 56) * ratio));
  if (width < Math.min(room, 720)) return playOnSight(); // a phone on its side, a very short window
  lcEl.style.width = `${width}px`;

  const height = stick.offsetHeight;
  const top = Math.max(12, Math.round((vh - height) / 2));
  track.style.setProperty("--hx-top", `${top}px`);
  const hold = Math.round(vh * 1.8); // how far the visitor scrolls while it holds
  track.style.height = `${height + hold}px`;

  if (!scrub) {
    // Start the play (a new run, so its animations are fresh) and stop its clock; the scroll moves it from here.
    state.lc += 1;
    render();
    scrub = { anims: [], total: 0, pan: 0, top: 0, start: 0, length: 1 };
    collect(scrub);
  }
  // The play starts as the drawing comes up the screen and ends a little before the hold lets go.
  const start = Math.round(vh * 0.6);
  Object.assign(scrub, { pan: Math.max(0, width - room), top, start, length: start - top + hold - Math.round(vh * 0.15) });
  update();
}

// Safari (WebKit) makes a new run's CSS animations only when it next works out the page's styles, so the list can come
// back empty straight after the run starts. Asking for a measurement first makes it work them out; if the list is still
// empty, the next scroll asks again. Collected late, they are paused and set to the scroll all the same.
function collect(s: Scrub): void {
  void lcEl.getBoundingClientRect();
  const anims = lcEl.getAnimations({ subtree: true });
  anims.forEach((a) => a.pause());
  s.anims = anims;
  s.total = Math.max(0, ...anims.map((a) => Number(a.effect?.getComputedTiming().endTime) || 0));
}

function update(): void {
  if (!scrub) return;
  if (!scrub.anims.length) collect(scrub);
  const p = clamp01((scrub.start - track.getBoundingClientRect().top) / scrub.length);
  const t = p * (scrub.total || PLAY_MS);
  for (const a of scrub.anims) a.currentTime = t;
  // the pan follows the scroll even if the animations could not be had
  lcEl.style.transform = scrub.pan ? `translate3d(${-Math.round(panAt(t / 1000) * scrub.pan)}px,0,0)` : "";
  railFill.style.transform = `scaleX(${p.toFixed(4)})`;
}

let frame = 0;
window.addEventListener("scroll", () => {
  if (scrub && !frame) frame = requestAnimationFrame(() => { frame = 0; update(); });
}, { passive: true });
// A phone's toolbar showing or hiding changes the height a little as the visitor scrolls; only a real change lays it out again.
window.addEventListener("resize", () => {
  if (window.innerWidth !== laidOut.w || Math.abs(window.innerHeight - laidOut.h) > 150) layout();
});
reduceMotion.addEventListener?.("change", layout);

if (typeof IntersectionObserver === "undefined") {
  state.lc = Math.max(state.lc, 1);
  render();
} else {
  const watcher = new IntersectionObserver((entries) => {
    if (!scrub && state.lc === 0 && entries.some((entry) => entry.isIntersecting)) { state.lc = 1; render(); }
  }, { threshold: 0.35 });
  watcher.observe(view);
}
layout();
document.fonts?.ready.then(layout); // the type settling can change the figure's height
