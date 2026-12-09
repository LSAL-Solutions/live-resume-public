"""Capture real Lab runs: each question on the two eval arms the Lab runs (resume-ask-eval-haiku and resume-ask-eval-super),
through the agent server, with the body the site sends (src/lib/lab/lab.ts) and every stream event saved with the second it
arrived. `scripts/lab-record.mts` turns the raw files into public/lab/recorded.json with the site's own reader, so a
recorded run has exactly the shape of a live one.

Run it where the agent server is reachable with a platform key that may run the arms (the eval runner's, platform `evals`,
tenant resume-visitors, as `scripts/run_evals.py` in agent-harness uses it):

    kubectl -n agent-harness port-forward svc/agent-server 12026:2026 &
    EVAL_KEY_RESUME_VISITORS=... python3 scripts/lab_capture.py --out /tmp/lab-raw --arm haiku --arm super \\
        --question "How much memory does one sandbox get?" ...

Needs httpx. Each run is one real question to the live arm (Haiku costs about a quarter of a cent; Super takes one to
three minutes through the full agent, and waits its turn when the GPU is busy), so ask for what you need.
"""
import argparse
import asyncio
import hashlib
import json
import os
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

import httpx

AGENTS = {"haiku": "resume-ask-eval-haiku", "super": "resume-ask-eval-super"}
TRAILER = "\n\n(The visitor is looking at the site plan.)"  # what Ask appends by default (lib/ask-notes.ts LOOKING[0])


def slug(question: str) -> str:
    return hashlib.sha256(question.encode()).hexdigest()[:10]


async def capture(client, server, key, arm, question, out):
    headers = {"authorization": f"Bearer {key}", "x-visitor-id": "lab-capture", "content-type": "application/json"}
    started_at = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    created = await client.post(f"{server}/threads", headers={**headers, "accept": "application/json"},
                                json={"metadata": {"lab": True, "arm": arm, "capture": True}})
    created.raise_for_status()
    thread_id = created.json()["thread_id"]
    body = {"assistant_id": AGENTS[arm], "input": {"messages": [{"type": "human", "content": question + TRAILER}]},
            "stream_mode": ["values", "messages-tuple"], "multitask_strategy": "reject",
            "config": {"recursion_limit": 80, "tags": ["lab", f"arm:{arm}", "capture"], "metadata": {"lab": True, "arm": arm}}}
    events, event, t0 = [], None, time.monotonic()
    async with client.stream("POST", f"{server}/threads/{thread_id}/runs/stream", headers={**headers, "accept": "text/event-stream"}, json=body) as response:
        response.raise_for_status()
        async for line in response.aiter_lines():
            if line.startswith("event:"):
                event = line[6:].strip()
            elif line.startswith("data:"):
                events.append({"t": round(time.monotonic() - t0, 3), "event": event, "data": line[5:].strip()})
    total = round(time.monotonic() - t0, 3)
    path = out / f"{slug(question)}-{arm}.json"
    path.write_text(json.dumps({"arm": arm, "question": question, "captured_at": started_at, "thread_id": thread_id, "total_s": total, "events": events}))
    print(f"{arm:5} {total:7.1f}s {len(events):4} events  {question[:60]}", file=sys.stderr, flush=True)


async def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--server", default="http://127.0.0.1:12026")
    ap.add_argument("--out", required=True)
    ap.add_argument("--arm", action="append", choices=sorted(AGENTS), required=True)
    ap.add_argument("--question", action="append", required=True)
    ap.add_argument("--parallel", type=int, default=2, help="runs at once (Super has ten slots in all: be kind)")
    args = ap.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    key = os.environ["EVAL_KEY_RESUME_VISITORS"]
    gate = asyncio.Semaphore(args.parallel)

    async def one(client, arm, question):
        async with gate:
            await capture(client, args.server, key, arm, question, out)

    async with httpx.AsyncClient(timeout=httpx.Timeout(900, connect=15)) as client:
        await asyncio.gather(*(one(client, a, q) for q in args.question for a in args.arm))


asyncio.run(main())
