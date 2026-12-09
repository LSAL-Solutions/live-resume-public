/** @jsxImportSource react */
// Ask's chat, whichever runtime it runs on (AskPalette.jsx, AskAgent.jsx): the floating composer that morphs open into
// the conversation, on assistant-ui's primitives.
import React from "react";
import { ComposerPrimitive, MessagePrimitive, ThreadPrimitive, useAuiState } from "@assistant-ui/react";

export const NAMES = { harness: "the harness", quantlay: "Quantlay", axis: "Axis Learning", resi: "MyLiveResi.app", estate: "the estate console" };
export const LABELS = { plan: "the site plan", harness: "the harness", quantlay: "Quantlay", axis: "Axis Learning", resi: "MyLiveResi.app", estate: "the estate console" };
// The quick prompts for what the visitor is looking at (the design's ASK_CTX, harness-build.jsx).
const ROLEQ = "Is Leo open to a role right now?";
const PROMPTS = {
  plan: ["What does the agent harness do?", "What runs on the three DGX Spark nodes?", "Which build should I start with?", ROLEQ],
  harness: ["What runs on the three DGX Spark nodes?", "What does a sandbox fence?", "How do the backends fit together?", ROLEQ],
  quantlay: ["Does Ask ever quote a price or an edge?", "Where do the 8,192 paths come from?", "How were the models adapted for Quantlay?", ROLEQ],
  axis: ["How does a photo become this week’s guide?", "How does the review loop work?", "Who can see a child’s answers?", ROLEQ],
  resi: ["What is MyLiveResi.app?", "How does the agent stay grounded?", "What does a pass cost?", ROLEQ],
  estate: ["How does a change become a pull request?", "Can the console change the cluster directly?", "What on the map is simulated?", ROLEQ],
};
export const KEY = "hb-ask-thread"; // the local runtime's conversation
export const THREAD_KEY = "hb-ask-agent-thread"; // the agent server's thread
export const OFFLINE = "I can’t reach the model right now. Try again in a moment, or talk to Leo directly.";
// The site's palette (styles/landing.css): the ink of the landing's Ask button and footer, its page colour, and the ledger
// green for the live dot. Archivo for controls and the title, Source Serif 4 for what is read.
const INK = "rgb(20,32,26)", RAISED = "rgb(41,56,47)", PAPER = "rgb(244,246,243)", MUTED = "rgb(160,172,165)", LIVE = "rgb(111,180,132)";
const SANS = "Archivo, 'Helvetica Neue', Arial, sans-serif", BODY = "'Source Serif 4', Georgia, 'Times New Roman', serif";
// The design's style-hover and style-focus, as rules; the field's placeholder colour per state.
const CSS = ".hb-ask-x:hover{background:rgb(41,56,47)!important;color:rgb(244,246,243)!important}.hb-ask-shut:hover{background:rgb(41,56,47)!important}"
  + ".hb-ask-chip:hover{color:rgb(244,246,243)!important}.hb-ask-shut .hb-ask-in::placeholder{color:rgb(244,246,243);opacity:1}.hb-ask-open .hb-ask-in::placeholder{color:rgba(244,246,243,0.38)}"
  + ".hb-ask-chips::-webkit-scrollbar{display:none}";

export const lookingAt = (page, current) => LABELS[page ? current : window.__hbFocus] || LABELS.plan;
export const read = (k) => { try { return sessionStorage.getItem(k); } catch (e) { return null; } };
export const write = (k, v) => { try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) {} };


// ── The chat ─────────────────────────────────────────────────────────────

const ArrowUp = () => <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13V3M3.5 7.5L8 3l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"></path></svg>;
const Stop = () => <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8" rx="1.5" fill="currentColor"></rect></svg>;
const Text = ({ text }) => <span style={{ whiteSpace: "pre-wrap" }}>{text}</span>;

function UserMessage() {
  return (
    <MessagePrimitive.Root style={{ alignSelf: "flex-end", maxWidth: "85%", boxSizing: "border-box", padding: "9px 13px", borderRadius: "14px 14px 4px 14px", background: PAPER, color: INK, font: "400 15px/23px " + BODY, overflowWrap: "anywhere" }}>
      <MessagePrimitive.Parts components={{ Text }} />
    </MessagePrimitive.Root>
  );
}
function AssistantMessage() {
  const status = useAuiState((s) => s.message.status);
  const empty = useAuiState((s) => !(s.message.parts || []).some((p) => p.type === "text" && p.text));
  const waiting = status && status.type === "running" && empty, failed = status && status.type === "incomplete" && status.reason === "error" && empty;
  return (
    <MessagePrimitive.Root style={{ alignSelf: "flex-start", maxWidth: "92%", boxSizing: "border-box", padding: "10px 14px", borderRadius: "14px 14px 14px 4px", background: RAISED, color: waiting ? MUTED : PAPER, font: "400 15px/23px " + BODY, textWrap: "pretty", overflowWrap: "anywhere" }}>
      {waiting ? "Checking the write-ups…" : failed ? OFFLINE : <MessagePrimitive.Parts components={{ Text }} />}
    </MessagePrimitive.Root>
  );
}

export function AskUI({ page, current }) {
  const [open, setOpen] = React.useState(false);
  const [view, setView] = React.useState({ kb: 0, vvh: 0, vw: 800, top: 0, left: 0 });
  const [focus, setFocus] = React.useState("plan"), [endAct, setEndAct] = React.useState(null);
  const inputRef = React.useRef(null), openRef = React.useRef(false);
  openRef.current = open;
  const running = useAuiState((s) => s.thread.isRunning);
  const empty = useAuiState((s) => s.composer.isEmpty);
  const fresh = useAuiState((s) => s.thread.messages.length === 0);

  const openChat = React.useCallback(() => { setOpen(true); requestAnimationFrame(() => { const el = inputRef.current; if (el && document.activeElement !== el) el.focus(); }); }, []);
  const closeChat = React.useCallback(() => { setOpen(false); const el = inputRef.current; if (el) el.blur(); }, []);
  React.useEffect(() => { if (running) setOpen(true); }, [running]); // a question sent from the shut composer opens it

  React.useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K")) { e.preventDefault(); openChat(); }
      else if (e.key === "Escape" && openRef.current) closeChat();
    };
    const onAsk = () => (openRef.current ? closeChat() : openChat());
    // the visible viewport: its height and where it starts (iOS scrolls the page to show a focused field), and the
    // on-screen keyboard's height below it, so the chat sits on the keyboard, not under it
    const onView = () => {
      // the visible viewport's own width too: under a pinch the page is wider than the screen
      const vv = window.visualViewport, vw = Math.round((vv && vv.width) || window.innerWidth || 800);
      setView(vv ? { kb: Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)), vvh: Math.round(vv.height), vw, top: Math.max(0, Math.round(vv.offsetTop)), left: Math.max(0, Math.round(vv.offsetLeft || 0)) } : { kb: 0, vvh: window.innerHeight, vw, top: 0, left: 0 });
    };
    // the landing: what the visitor is looking at (the quick prompts follow it), and the estate's map at the end
    const tick = window.setInterval(() => {
      if (page) return;
      setFocus(window.__hbFocus || "plan");
      const an = document.querySelector('[data-hb-dock][data-act="estate"]');
      setEndAct(an && parseFloat(an.getAttribute("data-o")) > 0.3 ? "estate" : null);
    }, 300);
    window.addEventListener("keydown", onKey);
    window.addEventListener("hb-ask", onAsk);
    window.addEventListener("resize", onView);
    if (window.visualViewport) { window.visualViewport.addEventListener("resize", onView); window.visualViewport.addEventListener("scroll", onView); }
    onView();
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("hb-ask", onAsk);
      window.removeEventListener("resize", onView);
      if (window.visualViewport) { window.visualViewport.removeEventListener("resize", onView); window.visualViewport.removeEventListener("scroll", onView); }
      window.clearInterval(tick);
    };
  }, [page, openChat, closeChat]);
  // the chat floats over the page: tell listeners it is open (for the Ask tab), but never ask them to make room
  React.useEffect(() => { window.dispatchEvent(new CustomEvent("hb-ask-state", { detail: { open, w: 400, overlay: true } })); window.__hbEndCard = false; }, [open]);
  // The sheet (a phone) locks the page beneath it, as a chat app's does: the body is fixed where the page stood, so a
  // touch on the sheet can't scroll the page or move Safari's bars, and iOS can't scroll the page to "reveal" the field
  // when it takes focus (which opened the sheet shifted). The landing holds its playhead meanwhile (__hbHold), so the
  // story stands where it was when the sheet goes; the scroll is put back on close.
  const sheet = open && view.vw < 640;
  React.useEffect(() => {
    if (!sheet) return;
    const b = document.body, y = window.scrollY || 0;
    const prev = { position: b.style.position, top: b.style.top, left: b.style.left, right: b.style.right, width: b.style.width, overflow: b.style.overflow };
    window.__hbHold = true;
    Object.assign(b.style, { position: "fixed", top: -y + "px", left: "0", right: "0", width: "100%", overflow: "hidden" });
    return () => { Object.assign(b.style, prev); window.scrollTo(0, y); window.__hbHold = false; };
  }, [sheet]);

  const still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const touch = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
  // A phone: the composer spans the foot of the screen, and the chat opens as a sheet the size of the visible viewport,
  // as a chat app's does: its composer docked on the keyboard when one is up, the conversation above it, nothing of
  // the page peeking through. The sheet is placed from the top so its edges follow the keyboard as it comes and goes.
  // iOS zooms into a field set below 16px, so the field reads at 16px, as the mobile composer's does.
  const vw = view.vw, narrow = vw < 640, kbOpen = touch && view.kb > 80;
  const vh = view.vvh || window.innerHeight || 800;
  const openH = Math.max(260, Math.min(640, vh - 96));
  const place = open
    ? (narrow ? { left: view.left || 0, right: "auto", top: view.top, bottom: "auto", width: vw, height: vh } : { right: 24, bottom: 24 + view.kb, width: Math.min(400, vw - 48), height: openH })
    : (narrow ? { left: (view.left || 0) + 16, right: "auto", top: view.top + vh - 16 - 52, bottom: "auto", width: vw - 32, height: 52 } : { right: 24, bottom: 24, width: 320, height: 52 });
  const ease = "cubic-bezier(.2,.7,.2,1)", t = (ms, delay = 0) => (still ? "0ms" : ms + "ms") + " " + ease + (delay && !still ? " " + delay + "ms" : "");
  const morph = ["width", "height", "left", "right", "top", "bottom", "border-radius", "box-shadow", "padding"].map((p) => p + " " + t(360)).concat("background-color " + t(260)).join(", ");
  const box = Object.assign({ position: "fixed", zIndex: 63, boxSizing: "border-box", overflow: "hidden", touchAction: sheet ? "none" : undefined, padding: sheet ? "10px 12px calc(10px + env(safe-area-inset-bottom, 0px))" : open ? "16px 12px 10px" : "8px 8px 8px 20px", borderRadius: sheet ? 0 : open ? 20 : 26,
    background: INK, color: PAPER, fontFamily: SANS, cursor: open ? "auto" : "text",
    boxShadow: open ? "0 24px 60px rgba(20,32,26,0.32)" : "0 10px 28px rgba(20,32,26,0.28)", transition: morph }, place);
  const upper = { flex: "1 1 auto", minHeight: 0, display: "flex", flexDirection: "column", gap: 14, marginBottom: open ? 12 : 0, opacity: open ? 1 : 0, visibility: open ? "visible" : "hidden",
    transition: open ? "opacity " + t(220, 160) + ", margin-bottom " + t(360) : "opacity " + t(120) + ", margin-bottom " + t(360) + ", visibility 0s linear " + (still ? 0 : 120) + "ms" };
  const dim = { position: "fixed", inset: 0, zIndex: 61, background: "rgba(20,32,26,0.42)", opacity: open ? 1 : 0, visibility: open ? "visible" : "hidden", transition: open ? "opacity 260ms ease" : "opacity 220ms ease, visibility 0s linear 220ms", cursor: "pointer" };
  const round = (bg, fg) => ({ all: "unset", boxSizing: "border-box", flex: "none", display: "inline-flex", alignItems: "center", justifyContent: "center", width: 36, height: 36, borderRadius: 18, background: bg, color: fg, cursor: "pointer", transition: "background-color " + t(260) + ", color " + t(260) + ", opacity 160ms ease" });
  const fs = touch ? 16 : 14;
  const prompts = PROMPTS[page ? current : focus] || PROMPTS.plan;
  const emptyText = page ? "Ask a question about " + (NAMES[current] || "the work") + ", or how it was built."
    : "Ask a question about the work, or how it was built.";

  return (
    <>
      <style>{CSS}</style>
      <div onClick={closeChat} aria-hidden="true" style={dim}></div>
      <aside aria-label="Ask my agent" className={open ? "hb-ask-open" : "hb-ask-shut"} style={box} onClick={open ? undefined : openChat}>
        <ThreadPrimitive.Root style={{ display: "flex", flexDirection: "column", height: "100%" }}>
          <div aria-hidden={open ? undefined : "true"} style={upper}>
            <div style={{ flex: "none", display: "flex", alignItems: sheet ? "center" : "flex-start", justifyContent: "space-between", gap: 12, padding: sheet ? "0 4px 8px" : "0 4px 12px", borderBottom: "1px solid rgba(244,246,243,0.1)" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                                <span style={{ font: "700 " + (sheet ? "16px/22px " : "18px/24px ") + SANS, color: PAPER }}>Ask my agent</span>
                <span style={{ display: "flex", alignItems: "center", gap: 6, font: "400 12px/18px " + BODY, color: MUTED }}>
                  <span style={{ flex: "none", width: 6, height: 6, borderRadius: 3, background: LIVE }}></span>
                  <span>Answers from the write-ups</span>
                </span>
              </div>
              <button type="button" className="hb-ask-x" tabIndex={open ? 0 : -1} onClick={(e) => { e.stopPropagation(); closeChat(); }} aria-label="Close" style={{ all: "unset", flex: "none", cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", width: 36, height: 36, margin: "-4px -4px 0 0", borderRadius: 10, font: "400 20px/1 " + SANS, color: MUTED }}>×</button>
            </div>
            <ThreadPrimitive.Viewport style={{ flex: "1 1 auto", minHeight: 0, overflowX: "hidden", overflowY: "auto", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch", touchAction: "pan-y", scrollbarWidth: "thin", scrollbarColor: "rgba(244,246,243,0.18) transparent", display: "flex", flexDirection: "column", gap: 10, padding: "2px 4px 4px" }}>
              <ThreadPrimitive.Empty>
                <p style={{ margin: "auto 0 4px", maxWidth: "22em", font: "400 " + (sheet ? "17px/24px " : "19px/27px ") + BODY, color: PAPER, textWrap: "pretty" }}>{emptyText}</p>
              </ThreadPrimitive.Empty>
              <ThreadPrimitive.Messages>{({ message }) => (message.role === "user" ? <UserMessage /> : <AssistantMessage />)}</ThreadPrimitive.Messages>
            </ThreadPrimitive.Viewport>
          </div>

          {/* the composer: the floating ink one while the chat is shut (the landing's Ask button), the mobile composer once it opens */}
          <ComposerPrimitive.Root style={{ flex: "none", display: "flex", flexDirection: "column", gap: open ? 10 : 0 }}>
            {open && (!kbOpen || (sheet && fresh)) && (
              <div className="hb-ask-chips" style={{ display: "flex", gap: 6, overflowX: "auto", margin: "0 -12px", padding: "0 12px 2px", scrollbarWidth: "none" }}>
                {prompts.map((p) => (
                  <ThreadPrimitive.Suggestion key={p} prompt={p} send className="hb-ask-chip"
                    style={{ all: "unset", boxSizing: "border-box", flex: "none", cursor: "pointer", whiteSpace: "nowrap", padding: "6px 12px", borderRadius: 999, background: RAISED, color: "rgba(244,246,243,0.62)", font: "500 12px/16px " + SANS, opacity: fresh ? 1 : 0.85 }}>
                    {p}
                  </ThreadPrimitive.Suggestion>
                ))}
              </div>
            )}
            <div style={{ display: "flex", alignItems: "flex-end", gap: 8 }}>
              <div style={{ flex: "1 1 auto", minWidth: 0, display: "flex", alignItems: "center", minHeight: 36, boxSizing: "border-box", padding: open ? "7px 12px" : "7px 0", borderRadius: 18, background: open ? RAISED : "rgba(41,56,47,0)", transition: ["padding", "background-color"].map((p) => p + " " + t(360)).join(", ") }}>
                <ComposerPrimitive.Input ref={inputRef} className="hb-ask-in" minRows={1} maxRows={5} aria-label="Ask a question about Leo’s work" autoComplete="off" enterKeyHint="send"
                  placeholder={open ? "Ask about the work…" : "Ask my agent"} onFocus={() => { if (!openRef.current) openChat(); }}
                  style={{ flex: "1 1 auto", minWidth: 0, margin: 0, padding: 0, border: "none", outline: "none", resize: "none", background: "transparent", color: PAPER, caretColor: PAPER,
                    font: open ? "400 " + fs + "px/22px " + BODY : "500 " + fs + "px/22px " + SANS, cursor: open ? "text" : "pointer", transition: "color " + t(260) }} />
              </div>
              {running ? (
                <ComposerPrimitive.Cancel aria-label="Stop" onClick={(e) => e.stopPropagation()} style={round(PAPER, INK)}><Stop /></ComposerPrimitive.Cancel>
              ) : !open && empty ? (
                <button type="button" aria-label="Open the chat" onClick={(e) => { e.stopPropagation(); openChat(); }} style={round(PAPER, INK)}><ArrowUp /></button>
              ) : (
                <ComposerPrimitive.Send aria-label="Send question" onClick={(e) => e.stopPropagation()} style={Object.assign(round(PAPER, INK), { opacity: empty ? 0.45 : 1 })}><ArrowUp /></ComposerPrimitive.Send>
              )}
            </div>
            {open && !sheet && (touch && !kbOpen
              ? <button type="button" aria-label="Close the chat" onClick={closeChat} style={{ all: "unset", cursor: "pointer", alignSelf: "center", display: "flex", alignItems: "center", justifyContent: "center", width: 112, height: 16 }}><span aria-hidden="true" style={{ width: 112, height: 4, borderRadius: 2, background: "rgba(244,246,243,0.15)" }}></span></button>
              : <span aria-hidden="true" style={{ alignSelf: "center", font: "500 11px/16px " + SANS, letterSpacing: "0.06em", color: "rgba(244,246,243,0.25)" }}>return to send</span>)}
          </ComposerPrimitive.Root>
        </ThreadPrimitive.Root>
      </aside>
    </>
  );
}
