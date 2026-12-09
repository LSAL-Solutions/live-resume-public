// Words the Lab's server sends the page (the page shows them as they are), kept in one place so the numbers in them are
// edited once. Super's latency is what the harness measured through the full agent (a dev run of the ask-grounding set,
// n=27, 2026-12-08), not a promise.
export const SUPER_LATENCY =
  "Super runs on Leo's own GPU and answers through the whole agent: its median is about 65 seconds and its slowest runs take over three minutes (Haiku: about 3 seconds). It also waits its turn when the GPU is busy.";

export const NOTICES = {
  haiku_capped: `The Lab's Haiku budget for today is used up, so this question runs on Super alone. ${SUPER_LATENCY} The budget starts over at 00:00 UTC.`,
  haiku_unavailable: `Haiku is paused: the Lab can't read today's spend counter, so it won't spend. This question runs on Super alone. ${SUPER_LATENCY}`,
  haiku_busy: "Haiku has too many runs in flight right now, so only Super answers this one.",
  super_busy: "Super is busy: all of its slots are in use. Here is a recorded run instead.",
} as const;

export const MESSAGES = {
  not_configured: "Live runs are off right now. The recorded runs still work.",
  session_required: "Confirm you're a person to start a live run.",
  bot_check: "I couldn't confirm you're a person. Try the check again.",
  too_large: "That request is too large.",
  bad_request: "That didn't come through. Try again.",
  too_long: "A question is at most 500 characters.",
  forbidden: "That request didn't come from this page.",
  rate_ip: "That's enough live runs from your address for now. The recorded runs still work.",
  rate_session: "That's the limit for one check. Confirm again to keep going.",
  rate_global: "A lot of people are running the Lab. Try again in a few minutes, or use the recorded runs.",
  rate_global_day: "The Lab's live runs for today are used up. The recorded runs still work, and the limit resets at 00:00 UTC.",
} as const;
