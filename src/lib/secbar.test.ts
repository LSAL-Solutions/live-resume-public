import assert from "node:assert/strict";
import { test } from "node:test";
import { sectionAt, type Box } from "./secbar.ts";

const page: Box[] = [
  { id: "notes", top: -900, bottom: 72 },
  { id: "evals", top: 72, bottom: 1400 },
  { id: "repos", top: 1400, bottom: 2000 },
];

test("a section a link has just scrolled to is the one marked, not the one above it still under the bar", () => {
  assert.equal(sectionAt(page, 76, false, 800), "evals");
});

test("the section holding the reading line is marked while reading it", () => {
  assert.equal(sectionAt(page.map((b) => ({ ...b, top: b.top - 500, bottom: b.bottom - 500 })), 76, false, 800), "evals");
  assert.equal(sectionAt([{ id: "notes", top: -900, bottom: 300 }, { id: "evals", top: 300, bottom: 1600 }], 76, false, 800), "notes");
});

test("between listed sections nothing is marked", () => {
  assert.equal(sectionAt([{ id: "model", top: -2000, bottom: -10 }, { id: "contact", top: 900, bottom: 1300 }], 76, false, 800), null);
});

test("at the end of the page the lowest listed section in view is marked, though it cannot reach the line", () => {
  const end: Box[] = [{ id: "model", top: -2000, bottom: -200 }, { id: "contact", top: 420, bottom: 760 }];
  assert.equal(sectionAt(end, 76, false, 800), null);
  assert.equal(sectionAt(end, 76, true, 800), "contact");
});
