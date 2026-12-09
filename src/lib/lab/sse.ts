// Server-sent events, both ways. The agent server streams `id:`, `event:` and `data:` lines, a blank line ending each
// event; the Lab sends its own events to the browser the same way. Pure.

export type SseEvent = { event: string; data: string };

/** The events in `body`, as they complete. Handles CRLF, comment lines, and `data:` split over several lines. */
export async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<SseEvent> {
  const decoder = new TextDecoder();
  const reader = body.getReader();
  let pending = "";
  let afterCr = false; // the last chunk ended in "\r": a "\n" that opens this one is the same line break, not a blank line
  let event = "message";
  let data: string[] = [];
  const flush = (): SseEvent | null => {
    const out = data.length ? { event, data: data.join("\n") } : null;
    event = "message";
    data = [];
    return out;
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      let text = decoder.decode(value, { stream: !done });
      if (afterCr && text.startsWith("\n")) {
        text = text.slice(1);
        afterCr = false; // the pair is whole; a chunk that was only this "\n" leaves nothing pending
      }
      if (text) afterCr = text.endsWith("\r");
      pending += text;
      const lines = pending.split(/\r\n|\n|\r/);
      pending = lines.pop() ?? "";
      for (const line of lines) {
        if (line === "") {
          const out = flush();
          if (out) yield out;
        } else if (line.startsWith(":")) {
          continue;
        } else {
          const at = line.indexOf(":");
          const field = at < 0 ? line : line.slice(0, at);
          const text = at < 0 ? "" : line.slice(at + 1).replace(/^ /, "");
          if (field === "event") event = text;
          else if (field === "data") data.push(text);
        }
      }
      if (done) break;
    }
    if (pending) {
      // a last line with no newline after it
      const at = pending.indexOf(":");
      if (at > 0 && pending.slice(0, at) === "data") data.push(pending.slice(at + 1).replace(/^ /, ""));
    }
    const out = flush();
    if (out) yield out;
  } finally {
    reader.releaseLock();
  }
}

/** One event for the browser: `event: <type>`, `data: <json>`. */
export const sseFrame = (type: string, payload: unknown) => `event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`;
