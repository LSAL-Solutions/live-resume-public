// The design called window.claude.complete, its host's model. Here that call goes to this site's /api/ask, which keeps
// the notes and the instructions on the server: only the conversation and the part of the site the visitor is looking
// at leave the browser (the design put that last line on the system prompt it built; the server rebuilds the prompt).
const LOOKING = /The visitor is looking at (.+)\.\s*$/;

if (typeof window !== "undefined" && !(window.claude && window.claude.complete)) {
  window.claude = {
    async complete({ system, messages }) {
      const looking = LOOKING.exec(String(system || ""));
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages, looking: looking ? looking[1] : null }),
      });
      const data = await res.json().catch(() => null);
      // A busy or offline reply still carries words for the visitor; anything else is the palette's own fallback.
      if (data && typeof data.answer === "string") return data.answer;
      throw new Error((data && data.error) || "unavailable");
    },
  };
}
