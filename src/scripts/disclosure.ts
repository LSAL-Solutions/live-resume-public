// Progressive disclosure on the landing (styles/disclosure.css, components/landing/SectionBar.astro).
// - The section bar: a sentinel just above it says when it has stuck (the header has scrolled away), and the section in
//   view (the one holding the line a link scrolls a section to, lib/secbar.ts) is marked on its link (aria-current),
//   worked out when an IntersectionObserver sees a section's edge cross that line, and once when a scroll ends.
//   On a phone the links scroll sideways, and the marked one is brought into view.
// - Folds (details.fold): a link to a fold, or to anything inside one, opens it before the browser scrolls there, on a
//   click, on a hash change (back and forward), and on load. "Open all" (data-fold-all, aria-controls naming the group)
//   opens or closes every fold in its group, and says which it will do (its data-label-open and data-label-close, or
//   "Open all" and "Close all" and its data-fold-all). Printing opens every fold and table view, and
//   puts each back as it was afterwards.

import { sectionAt } from "../lib/secbar";

const reduce = matchMedia("(prefers-reduced-motion: reduce)");

// ---- the section bar ----

const bar = document.querySelector<HTMLElement>("[data-secbar]");
const sentinel = document.querySelector<HTMLElement>("[data-secbar-sentinel]");
if (bar && sentinel) {
  new IntersectionObserver(([e]) => bar.classList.toggle("is-stuck", !e.isIntersecting && e.boundingClientRect.top < 0)).observe(sentinel);

  const list = bar.querySelector<HTMLElement>(".secbar-links");
  const links = new Map<string, HTMLAnchorElement>();
  bar.querySelectorAll<HTMLAnchorElement>("[data-secbar-link]").forEach((a) => links.set(a.dataset.secbarLink ?? "", a));
  const sections = [...links.keys()].map((id) => document.getElementById(id)).filter((s): s is HTMLElement => s !== null);
  let current: string | null = null;

  const show = (link: HTMLAnchorElement) => {
    if (!list || list.scrollWidth <= list.clientWidth) return;
    const left = link.getBoundingClientRect().left - list.getBoundingClientRect().left + list.scrollLeft;
    list.scrollTo({ left: left - (list.clientWidth - link.offsetWidth) / 2, behavior: reduce.matches ? "auto" : "smooth" });
  };
  // the reading line: just under where a link to a section puts its top (its scroll-margin-top)
  const line = (parseFloat(sections[0] ? getComputedStyle(sections[0]).scrollMarginTop : "") || 72) + 4;
  const mark = () => {
    const root = document.documentElement;
    const atEnd = innerHeight + scrollY >= root.scrollHeight - 2;
    const boxes = sections.map((s) => {
      const r = s.getBoundingClientRect();
      return { id: s.id, top: r.top, bottom: r.bottom };
    });
    const id = sectionAt(boxes, line, atEnd, innerHeight);
    if (id === current) return;
    if (current) links.get(current)?.removeAttribute("aria-current");
    current = id;
    const link = id ? links.get(id) : undefined;
    if (link) {
      link.setAttribute("aria-current", "location");
      show(link);
    }
  };
  // when a section's edge crosses the reading line (the band's top) or comes into the upper part of the screen, the marked
  // section is worked out again from the sections' boxes (lib/secbar.ts): no per-frame scroll listener
  const spy = new IntersectionObserver(() => mark(), { rootMargin: `-${line}px 0px -55% 0px`, threshold: [0, 0.25, 0.5, 0.75, 1] });
  // and once a scroll has come to rest (one event per scroll, not per frame): a link to the last section ends the page
  // without that section's edge crossing the line
  addEventListener("scrollend", mark, { passive: true });
  sections.forEach((s) => spy.observe(s));
}

// ---- folds ----

const target = (hash: string) => {
  if (hash.length < 2) return null;
  try {
    return document.getElementById(decodeURIComponent(hash.slice(1)));
  } catch {
    return null;
  }
};

/** Open what `el` needs to show: its own fold (an article that holds one) and every details around it. Whether any was closed. */
const openTo = (el: Element | null) => {
  if (!el) return false;
  let opened = false;
  const own = el instanceof HTMLDetailsElement ? el : el.querySelector(":scope > details.fold");
  if (own instanceof HTMLDetailsElement && !own.open) {
    own.open = true;
    opened = true;
  }
  for (let d = el.parentElement?.closest("details"); d; d = d.parentElement?.closest("details")) {
    if (!d.open && !d.matches("[data-rmenu]")) {
      d.open = true;
      opened = true;
    }
  }
  return opened;
};

// a click on an in-page link: open first, so the browser's own scroll lands on the open note
document.addEventListener(
  "click",
  (e) => {
    const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[href^="#"]') : null;
    if (a) openTo(target(a.getAttribute("href") ?? ""));
  },
  true,
);
addEventListener("hashchange", () => {
  const t = target(location.hash);
  if (openTo(t)) t?.scrollIntoView();
});
{
  const t = target(location.hash);
  if (openTo(t)) requestAnimationFrame(() => t?.scrollIntoView());
}

// "Open all" for a group of folds
document.querySelectorAll<HTMLButtonElement>("[data-fold-all]").forEach((button) => {
  const group = document.getElementById(button.getAttribute("aria-controls") ?? "");
  if (!group) return;
  const what = button.dataset.foldAll ?? "";
  const folds = () => [...group.querySelectorAll<HTMLDetailsElement>("details.fold")];
  const update = () => {
    const all = folds().every((f) => f.open);
    button.textContent = (all ? button.dataset.labelClose : button.dataset.labelOpen) ?? `${all ? "Close" : "Open"} all ${what}`;
    button.setAttribute("aria-expanded", String(all));
  };
  button.addEventListener("click", () => {
    const open = !folds().every((f) => f.open);
    folds().forEach((f) => (f.open = open));
    update();
  });
  group.addEventListener("toggle", update, true); // toggle doesn't bubble; it is seen on the way down
  update();
});

// printing: everything open, then as it was
let wasClosed: HTMLDetailsElement[] = [];
addEventListener("beforeprint", () => {
  wasClosed = [...document.querySelectorAll<HTMLDetailsElement>("details.fold, details.tview, details.ev-tv")].filter((d) => !d.open);
  wasClosed.forEach((d) => (d.open = true));
});
addEventListener("afterprint", () => {
  wasClosed.forEach((d) => (d.open = false));
  wasClosed = [];
});
