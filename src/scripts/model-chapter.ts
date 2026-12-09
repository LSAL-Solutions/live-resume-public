// The Quantlay model chapter's behaviour (components/landing/ModelChapter.astro). The page arrives with the model map showing
// and every box a button; this adds the rest:
//
//   switcher  a tab list on a wide screen (arrows move, Enter selects) and a select on a phone; the view is in the URL hash
//             (#model-map, #unit-matchups, #live-loop, #outcomes), so a link opens it and a reload keeps it; a selection
//             indicator slides to the chosen tab
//   status    the chip beside the switcher: the view's status, or nothing for the model map; it pops when the words change
//   detail    a box opens its detail in the strip under the diagram, one at a time; a second click, Esc or the close button
//             closes it; the strip takes focus when it opens
//   replay    "Watch one possession" plays the clip in place, muted; the poster stays until then
//   on sight  the title, a view's diagram, the bars, the proof cards and the bridge enter when first seen; a view switch
//             assembles the incoming diagram again, faster; the tagline lights word by word as the visitor scrolls past
//
// Motion is an addition to a page that is already whole. The script only arms a part (.mdl-armed: hidden until seen, or .is-live
// for the tagline's muted words) that is still below the fold when it starts, so arriving at #model never flashes; with
// reduced motion, or without IntersectionObserver, it arms nothing and the chapter stays at full ink. The CSS holds the
// animations (styles/model-chapter.css); this adds and removes the classes that start them.
//
// "Ask about this" is the landing's own (scripts/landing.ts): a [data-ask] button opens the drawer, and its data-ask-q puts a
// question in the composer, unsent.
export {}; // a module, so its names stay its own

const root = document.getElementById("model");

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

function init(root: HTMLElement): void {
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const list = tabs[0]?.parentElement ?? null; // the tablist
  const indicator = list?.querySelector<HTMLElement>(".mdl-ind") ?? null;
  const select = root.querySelector<HTMLSelectElement>("[data-mdl-select]");
  const chip = root.querySelector<HTMLElement>("[data-mdl-status]");
  const bar = root.querySelector<HTMLElement>(".mdl-bar");
  const panels = [...root.querySelectorAll<HTMLElement>(".mdl-panel")];
  const clip = root.querySelector<HTMLVideoElement>("[data-mdl-clip]");
  const ids = panels.map((panel) => panel.id);

  // Reduced motion: nothing moves. No IntersectionObserver: nothing can be seen for the first time, so nothing is armed.
  const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const canWatch = !reduced && typeof IntersectionObserver !== "undefined";

  root.classList.add("mdl-js");

  const activePanel = (): HTMLElement | undefined => panels.find((panel) => panel.classList.contains("is-active"));

  // Close whatever is open in a view, and say so to the buttons.
  function closeIn(panel: Element): HTMLElement | null {
    const open = panel.querySelector<HTMLElement>('.mdl-node[aria-expanded="true"]');
    open?.setAttribute("aria-expanded", "false");
    panel.querySelector(".mdl-detail.is-open")?.classList.remove("is-open");
    return open;
  }

  // The selection indicator sits under the selected tab. It moves over 400ms when the visitor chooses; it snaps, with no
  // transition, on first placement, when the list is resized, and when the fonts settle (a different width is not a move).
  function place(snap: boolean): void {
    if (!list || !indicator) return;
    const selected = tabs.find((tab) => tab.getAttribute("aria-selected") === "true");
    if (!selected || !selected.offsetWidth) {
      list.classList.remove("has-ind"); // the list is not showing (a phone): the tab keeps its own fill
      return;
    }
    if (snap) {
      list.classList.add("is-snap");
    } else {
      list.classList.remove("is-snap");
      void indicator.offsetWidth; // let the transition back on before the position changes
    }
    list.style.setProperty("--ind-x", `${selected.offsetLeft}px`);
    list.style.setProperty("--ind-w", `${selected.offsetWidth}px`);
    list.classList.add("has-ind");
  }

  // The chip pops when its words change, not when the same view is chosen again.
  let shown = "";
  function setStatus(text: string, pop: boolean): void {
    if (!chip) return;
    chip.textContent = text;
    chip.hidden = !text;
    if (pop && !reduced && text && text !== shown) {
      chip.classList.remove("is-pop");
      void chip.offsetWidth; // restart the pop
      chip.classList.add("is-pop");
    }
    shown = text;
  }

  // A view's diagram assembles again, faster: take the class off, make the page notice, put it back.
  function assemble(stage: HTMLElement): void {
    stage.classList.remove("is-in", "is-quick");
    void stage.offsetWidth;
    stage.classList.add("is-in", "is-quick");
  }

  function activate(id: string, animate: boolean): void {
    if (!ids.includes(id)) return;
    for (const panel of panels) {
      closeIn(panel);
      panel.classList.toggle("is-active", panel.id === id);
    }
    for (const tab of tabs) {
      const on = tab.dataset.view === id;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
    }
    if (select && select.value !== id) select.value = id;
    setStatus(activePanel()?.dataset.status ?? "", animate);
    place(!animate);
    // Chosen, so it is seen: whatever was waiting for its first sight is shown, and plays the quick assembly.
    const stage = activePanel()?.querySelector<HTMLElement>(".mdl-stage");
    if (stage) {
      stage.classList.remove("mdl-armed");
      if (animate && !reduced) assemble(stage);
    }
  }

  // A choice from the switcher puts the view in the address; a hash on arrival or a followed link opens the view and brings
  // the switcher into sight. "#model" alone is the chapter, which opens on the model map.
  const choose = (id: string): void => {
    activate(id, activePanel()?.id !== id); // choosing the view already showing does not replay it
    history.replaceState(null, "", `#${id}`);
  };
  const fromHash = (scroll: boolean, animate: boolean): void => {
    const id = decodeURIComponent(location.hash.slice(1));
    if (!ids.includes(id)) return;
    activate(id, animate);
    if (scroll) bar?.scrollIntoView({ block: "start" });
  };

  for (const tab of tabs) tab.addEventListener("click", () => choose(tab.dataset.view ?? ""));
  select?.addEventListener("change", () => choose(select.value));
  list?.addEventListener("keydown", (event) => {
    const key = (event as KeyboardEvent).key;
    const at = tabs.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const to = key === "ArrowRight" ? (at + 1) % tabs.length : key === "ArrowLeft" ? (at - 1 + tabs.length) % tabs.length : key === "Home" ? 0 : key === "End" ? tabs.length - 1 : -1;
    if (to < 0) return;
    event.preventDefault();
    tabs.forEach((tab, i) => (tab.tabIndex = i === to ? 0 : -1));
    tabs[to].focus(); // arrows move; Enter or Space (a click) selects
  });
  window.addEventListener("hashchange", () => fromHash(true, true));

  root.addEventListener("click", (event) => {
    const target = event.target as Element;

    const node = target.closest<HTMLButtonElement>(".mdl-node");
    if (node) {
      const panel = node.closest<HTMLElement>(".mdl-panel");
      const detail = document.getElementById(node.getAttribute("aria-controls") ?? "");
      if (!panel || !detail) return;
      const wasOpen = node.getAttribute("aria-expanded") === "true";
      closeIn(panel);
      if (wasOpen) return; // a second click closes it
      node.setAttribute("aria-expanded", "true");
      detail.classList.add("is-open");
      detail.focus({ preventScroll: true });
      detail.scrollIntoView({ block: "nearest" }); // its scroll-margin keeps it clear of the phone's Ask bar
      return;
    }

    if (target.closest("[data-mdl-close]")) {
      const panel = target.closest<HTMLElement>(".mdl-panel");
      const open = panel ? closeIn(panel) : null;
      open?.focus();
      return;
    }

    if (target.closest("[data-mdl-replay]") && clip) {
      clip.scrollIntoView({ block: "center" });
      void clip.play().catch(() => {}); // muted, so the browser allows it; if not, the controls are there
    }
  });

  root.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const panel = activePanel();
    const open = panel ? closeIn(panel) : null;
    if (open) {
      event.preventDefault();
      open.focus();
    }
  });

  // First sight. Each [data-mdl-rv] part that is below the fold now (and in the view that is showing) is hidden until it has
  // been seen, then plays its entrance once. A part already in view, or above it, is left as it is.
  function armOnSight(): void {
    if (!canWatch) return;
    const parts = [...root.querySelectorAll<HTMLElement>("[data-mdl-rv]")].filter((part) => {
      const panel = part.closest(".mdl-panel");
      return (!panel || panel.classList.contains("is-active")) && part.getBoundingClientRect().top >= window.innerHeight;
    });
    if (!parts.length) return;
    const seen = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const part = entry.target as HTMLElement;
          seen.unobserve(part);
          if (part.classList.contains("mdl-armed")) part.classList.add("is-in");
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.1 },
    );
    for (const part of parts) {
      part.classList.add("mdl-armed");
      seen.observe(part);
    }
  }

  // The tagline's words light in reading order as the block scrolls through the screen: none when its top is at 85% of the
  // screen's height, all when its bottom is at 45%, and back again on the way up. Its state follows the scroll position, so
  // it is set at once on the first paint wherever the page opens (all lit if the block is already behind the visitor). The
  // scroll listener exists only while the block is near the screen, and runs at most once a frame.
  function lightOnScroll(): void {
    const tagline = root.querySelector<HTMLElement>("[data-mdl-tagline]");
    const words = tagline ? [...tagline.querySelectorAll<HTMLElement>(".mdl-tw")] : [];
    if (!canWatch || !tagline || !words.length) return;

    let lit = -1;
    const paint = (): void => {
      const box = tagline.getBoundingClientRect();
      const vh = window.innerHeight;
      const span = vh * 0.4 + box.height; // from top at 85% to bottom at 45%
      const progress = span > 0 ? clamp01((vh * 0.85 - box.top) / span) : 1;
      const count = Math.ceil(progress * words.length);
      if (count === lit) return;
      lit = count;
      words.forEach((word, i) => word.classList.toggle("is-lit", i < count));
    };

    let queued = false;
    const onScroll = (): void => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        paint();
      });
    };
    const near = new IntersectionObserver(
      (entries) => {
        const on = entries[entries.length - 1]?.isIntersecting ?? false;
        if (on) window.addEventListener("scroll", onScroll, { passive: true });
        else window.removeEventListener("scroll", onScroll);
        paint(); // the state it left in, or the one it came in with
      },
      { rootMargin: "20% 0px" },
    );

    tagline.classList.add("is-live");
    paint();
    // The colour change is switched on a frame after the first paint, so a tagline that opens part lit does not fade in.
    requestAnimationFrame(() => requestAnimationFrame(() => tagline.classList.add("is-ready")));
    near.observe(tagline);
  }

  fromHash(true, false);
  place(true);
  armOnSight();
  lightOnScroll();

  // A different width is not a move: the indicator snaps when the list is resized or the fonts settle.
  if (list) {
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => place(true)).observe(list);
    else window.addEventListener("resize", () => place(true));
  }
  void document.fonts?.ready.then(() => place(true));
}

if (root) init(root);
