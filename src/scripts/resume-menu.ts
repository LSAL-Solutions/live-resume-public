// The résumé menus (components/ResumeMenu.astro, and SiteHeader's in harness-build.jsx). Each is a <details>, so it opens
// and closes with no script at all; this adds what a menu is expected to do. A press outside it, focus leaving it or
// Escape closes it, opening one closes any other, and its list opens upward or right-aligned when it would run off the
// screen. The listeners sit on the document, so a menu React draws later (the /build header) is covered too; the page
// may load this module from both places, and it listens once.
const MENU = "details[data-rmenu]";
const EDGE = 8;

function place(menu: HTMLDetailsElement) {
  const panel = menu.querySelector<HTMLElement>(".rmenu-panel");
  const summary = menu.querySelector("summary");
  if (!panel || !summary) return;
  delete menu.dataset.up;
  delete menu.dataset.end;
  const list = panel.getBoundingClientRect();
  const top = summary.getBoundingClientRect().top;
  if (list.right > document.documentElement.clientWidth - EDGE) menu.dataset.end = "";
  if (list.bottom > window.innerHeight - EDGE && top - list.height - 4 >= EDGE) menu.dataset.up = "";
}

function closeOthers(keep: EventTarget | null) {
  document.querySelectorAll<HTMLDetailsElement>(MENU + "[open]").forEach((m) => {
    if (!(keep instanceof Node && m.contains(keep))) m.open = false;
  });
}

const root = document.documentElement;
if (!root.hasAttribute("data-rmenu-ready")) {
  root.setAttribute("data-rmenu-ready", "");
  // toggle doesn't bubble: the document hears it while it is captured on the way down
  document.addEventListener(
    "toggle",
    (e) => {
      const menu = e.target;
      if (!(menu instanceof HTMLDetailsElement) || !menu.matches(MENU) || !menu.open) return;
      closeOthers(menu);
      place(menu);
    },
    true,
  );
  // a press outside (pointerdown: iOS sends no click to the document for a tap on plain page) or focus tabbing away
  document.addEventListener("pointerdown", (e) => closeOthers(e.target));
  document.addEventListener("focusin", (e) => closeOthers(e.target));
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const menu = document.querySelector<HTMLDetailsElement>(MENU + "[open]");
    if (!menu) return;
    const within = menu.contains(document.activeElement);
    menu.open = false;
    if (within) menu.querySelector("summary")?.focus();
  });
}
