// The /testflight form: post the email and the chosen apps to /api/testflight and say what happened. The server's own
// message is shown for anything it refuses; the page is server-rendered with the apps it offers, so there is nothing
// to look up here. Without a form on the page (TestFlight off), this does nothing.
const form = document.querySelector<HTMLFormElement>("[data-tf-form]");

if (form) {
  const status = form.querySelector<HTMLElement>("[data-tf-status]")!;
  const button = form.querySelector<HTMLButtonElement>("button[type=submit]")!;
  const email = form.querySelector<HTMLInputElement>("input[name=email]")!;

  const say = (text: string, kind: "ok" | "error" | "" = "") => {
    status.textContent = text;
    status.classList.toggle("tf-ok", kind === "ok");
    status.classList.toggle("tf-error", kind === "error");
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const apps = data.getAll("apps").map(String);
    if (!apps.length) return say("Pick at least one app.", "error");
    if (!email.checkValidity() || !email.value.trim()) return say("That doesn’t look like an email address.", "error");

    button.disabled = true;
    say("Sending…");
    try {
      const res = await fetch("/api/testflight", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.value, apps, hp: data.get("hp") ?? "", "cf-turnstile-response": data.get("cf-turnstile-response") ?? undefined }),
      });
      const reply = (await res.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
      if (res.ok && reply?.ok) {
        say(`Done. Look for an email from TestFlight at ${email.value.trim()}. Open it on your iPhone or iPad.`, "ok");
        form.querySelectorAll<HTMLInputElement>("input[name=apps]").forEach((box) => (box.checked = false));
        email.value = "";
      } else {
        say(reply?.message ?? "That didn’t work. Email me and I’ll add you by hand.", "error");
      }
    } catch {
      say("I couldn’t reach the server. Try again, or email me.", "error");
    } finally {
      button.disabled = false;
      (window as unknown as { turnstile?: { reset(): void } }).turnstile?.reset();
    }
  });
}
