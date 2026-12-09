// Which section the section bar marks (scripts/disclosure.ts): the one that holds the reading line, just under where a link
// to a section lands it (its scroll-margin-top, styles/disclosure.css). A section's top at the line is that section's, so a
// click on a link marks the section clicked and not the one above it, whose last pixels are still under the bar. Between the
// listed sections (How I work is not one) nothing is marked. At the end of the page, where the last sections cannot scroll up
// to the line, the lowest listed section in view is marked.

export type Box = { id: string; top: number; bottom: number };

/** The id to mark: `boxes` are the listed sections in page order, `line` the reading line from the top of the window,
 *  `atEnd` whether the page is scrolled to its end, `viewBottom` the window's height. */
export function sectionAt(boxes: Box[], line: number, atEnd: boolean, viewBottom: number): string | null {
  let id: string | null = null;
  for (const b of boxes) if (b.top <= line && b.bottom > line) id = b.id;
  if (atEnd) {
    const seen = boxes.filter((b) => b.top < viewBottom && b.bottom > line);
    if (seen.length) id = seen[seen.length - 1].id;
  }
  return id;
}
