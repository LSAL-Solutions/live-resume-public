// Cloudflare Turnstile's widget in the browser, for the pages that buy a session with a pass: the Lab (scripts/lab.ts, action
// `lab`) and Ask's chat (scripts/ask-session.ts, action `ask`). The server checks the token with Cloudflare, and the action
// and hostname it came from (lib/turnstile.ts).
//
// The widget renders in "interaction-only" mode and is run on demand: a visitor sees nothing unless Cloudflare needs them to
// do something, and then the widget shows in its container.
export type TurnstileApi = { render(el: HTMLElement, options: Record<string, unknown>): string; execute(id: string): void; reset(id: string): void };

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const TIMEOUT_MS = 45_000;

let loading: Promise<TurnstileApi> | null = null;

/** Cloudflare's script, loaded once; a load that failed is tried again by the next caller. */
export function loadTurnstile(): Promise<TurnstileApi> {
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const have = (window as unknown as { turnstile?: TurnstileApi }).turnstile;
    if (have) return resolve(have);
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve((window as unknown as { turnstile: TurnstileApi }).turnstile);
    script.onerror = () => {
      script.remove();
      loading = null;
      reject(new Error("The bot check couldn’t load."));
    };
    document.head.append(script);
  });
  return loading;
}

/** A solver for one widget: `solve(siteKey)` runs the check and resolves with a token (one at a time: a call while one is
 *  running gets that one's token). It rejects with a sentence for the visitor when the check fails, times out or can't load. */
export function turnstileSolver(container: () => HTMLElement, action: string): (siteKey: string) => Promise<string> {
  let widget: string | null = null;
  let pending: { resolve: (token: string) => void; reject: (e: Error) => void; timer: number } | null = null;
  let running: Promise<string> | null = null;

  const settle = (how: (p: NonNullable<typeof pending>) => void) => {
    const p = pending;
    if (!p) return;
    pending = null;
    clearTimeout(p.timer);
    how(p);
  };
  const fail = (why: string) => () => settle((p) => p.reject(new Error(why)));

  async function run(siteKey: string): Promise<string> {
    const api = await loadTurnstile();
    return new Promise<string>((resolve, reject) => {
      pending = { resolve, reject, timer: window.setTimeout(fail("The bot check took too long. Try again."), TIMEOUT_MS) };
      try {
        if (widget === null) {
          widget = api.render(container(), {
            sitekey: siteKey, action, appearance: "interaction-only", execution: "execute", "refresh-expired": "auto",
            callback: (token: string) => settle((p) => p.resolve(token)),
            "error-callback": fail("The bot check failed. Try again."),
            "timeout-callback": fail("The bot check timed out. Try again."),
          });
        } else api.reset(widget);
        api.execute(widget);
      } catch (e) {
        settle((p) => p.reject(e instanceof Error ? e : new Error("The bot check failed. Try again.")));
      }
    });
  }

  return (siteKey) => (running ??= run(siteKey).finally(() => { running = null; }));
}
