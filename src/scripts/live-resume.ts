// Live Résumé's landing: the design's logic class (one piece of state, `open`) as plain DOM. The claim in the hero shows
// its source to start; the button hides and shows it, and the disclosure animates both ways off data-open (the CSS).
const toggle = document.querySelector<HTMLButtonElement>("[data-src-toggle]");
const source = document.querySelector<HTMLElement>(".src-wrap");

if (toggle && source) {
  let open = true;
  toggle.addEventListener("click", () => {
    open = !open;
    toggle.setAttribute("aria-expanded", String(open));
    toggle.textContent = open ? "Hide source" : "Show source";
    source.dataset.open = String(open);
    source.setAttribute("aria-hidden", String(!open));
  });
}
