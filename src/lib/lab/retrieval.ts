// What retrieve-first put in front of the model, read from the run's thread values (`retrieved`, the block the agent
// server adds to the question; agent-harness middleware/retrieve_first.py): a note, then a `From /library/<mount>/:`
// section per library, and under it each passage as `[<title> (<path>, lines a-b, as of <date>)]` and its text. The
// passages are shown whole: nothing in the corpus is proprietary (owner, 2026-12-08). Pure.

export type Passage = { title: string; path: string; lines: string | null; as_of: string | null; text: string };
export type Mount = { mount: string; passages: Passage[] };
export type Retrieved = { note: string; mounts: Mount[] };

const SECTION = /^From (\/library\/[^/\s]+\/):[ \t]*$/gm;
const HEADER = /^\[(.+?) \((\/[^,\n)]+)(?:, lines (\d+-\d+))?(?:, as of ([^)\n]+))?\)\]$/gm;

export function parseRetrieved(block: unknown): Retrieved | null {
  if (typeof block !== "string" || !block.trim()) return null;
  const sections = [...block.matchAll(SECTION)];
  const note = block.slice(0, sections[0]?.index ?? block.length).trim();
  const mounts: Mount[] = sections.map((section, i) => {
    const start = (section.index ?? 0) + section[0].length;
    const end = sections[i + 1]?.index ?? block.length;
    const body = block.slice(start, end);
    const marks = [...body.matchAll(HEADER)];
    const passages = marks.map((mark, j) => {
      const from = (mark.index ?? 0) + mark[0].length;
      const to = marks[j + 1]?.index ?? body.length;
      return { title: mark[1], path: mark[2], lines: mark[3] ?? null, as_of: mark[4] ?? null, text: body.slice(from, to).trim() };
    });
    return { mount: section[1], passages };
  });
  return { note, mounts };
}
