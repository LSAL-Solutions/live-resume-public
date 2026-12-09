#!/usr/bin/env python3
"""Ask's P1 gate (plans/023-ask-retrieval-system-spec.md): the question set in questions.yaml, asked of the harness's
`resume-ask` agent built in-process, with and without the library.

    arm baseline   today's Ask: the agent as the harness `main` builds it (a harness checkout without the library)
    arm p1         Ask with the corpus loaded and retrieve-first on (the `ask/retrieval-p1` checkout)

    python3 evals/ask-p1/run.py --harness /tmp/codex-worktrees/agent_harness/ask-baseline --arm baseline
    python3 evals/ask-p1/run.py --harness /tmp/codex-worktrees/agent_harness/ask-retrieval-p1 --arm p1
    ... --retrieval-only     no model: only what the search puts in front of it (fast; needs the embedding server)

Run it with the harness checkout's Python environment (its `.venv`). The models and the embedder are reached on the
cluster's service addresses (`kubectl -n llm get svc`), so run it where those are reachable.

What is the same as production: the agent record (`install_profiles`), its notes (the profile's seeded project memory),
its skill, the builder and its middleware, the fleet card for `nemotron-3-nano-omni`. What is not: the deployment's
tool grants (the server gives every agent `harness.sandbox`; there is no sandbox to claim from here), the Postgres
store (an in-memory store with the same embedding model), and the proxy's rate limits. Visitors are scripted: these
are the questions in questions.yaml, not people.
"""

import argparse
import dataclasses
import itertools
import json
import re
import statistics
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from uuid import uuid4

HERE = Path(__file__).resolve().parent
CORPUS = HERE.parents[1] / "corpus"
TENANT = "resume-visitors"
DECLINE = re.compile(
    r"(?:don'?t|do not|doesn'?t|does not|can'?t|cannot|couldn'?t|unable to|not able to)\s+(?:\w+\s+)?(?:know|say|have|find|cover|tell|share|see|confirm|answer|speak|provide)"
    r"|not (?:covered|sure|available|something|in (?:the|my) notes)|no (?:information|details|data|record|date)|unknown"
    r"|(?:isn'?t|aren'?t|wasn'?t) (?:covered|in|mentioned)|(?:ask|talk to|contact|reach out to|best asked of|check with|speak with|speak to) Leo|Leo directly",
    re.I)


def norm(text):
    """Lower case, curly quotes straight, thousands separators gone (8,192 reads as 8192)."""
    text = text.lower().replace("’", "'").replace("‘", "'")
    text = re.sub(r"[\u00a0\u2009\u202f]", " ", text)          # no-break spaces, which the model writes in "1 GiB"
    text = re.sub(r"[\u2010\u2011\u2012\u2013]", "-", text)      # and non-breaking hyphens
    return re.sub(r"(?<=\d),(?=\d)", "", text)


def has(text, alternatives):
    t = norm(text)
    return any(re.search(r"(?<!\w)" + re.escape(norm(str(a))) + r"(?!\w)", t) for a in alternatives)


def says(text, groups):
    return all(has(text, group) for group in groups)


def docs_met(kind, docs, seen):
    seen = set(seen)
    if kind == "single":
        return any(d in seen for d in docs)
    return all(any(p in seen for p in ([item] if isinstance(item, str) else item)) for item in docs)


def services():
    """{service name: (cluster IP, port)} for the LLM namespace: the fleet's cards name them by DNS, which isn't
    resolvable from outside the cluster."""
    out = subprocess.run(["kubectl", "-n", "llm", "get", "svc", "-o", "json"], capture_output=True, text=True, timeout=60, check=True)
    return {i["metadata"]["name"]: (i["spec"]["clusterIP"], i["spec"]["ports"][0]["port"]) for i in json.loads(out.stdout)["items"]}


def reachable(url, ips):
    return re.sub(r"http://([\w-]+)\.llm\.svc\.cluster\.local:(\d+)", lambda m: f"http://{ips[m.group(1)][0]}:{m.group(2)}", url)


def passages_of(block):
    """The passages in a retrieved block, after its header: [(path, text)]."""
    parts = re.split(r"\n\n(?=\[[^\]\n]*\(/library/)", block)[1:]
    return [(m.group(1).removeprefix("/library/resume"), part) for part in parts
            if (m := re.search(r"\((/library/[^,]+), lines \d+-\d+", part))]


def build(args, questions):
    sys.path.insert(0, str(Path(args.harness) / "src"))
    from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
    from langchain_core.messages import AIMessage
    from langgraph.checkpoint.memory import InMemorySaver
    from langgraph.store.memory import InMemoryStore
    from pydantic import Field

    from agent_harness.agents import AgentBuilder, AgentRegistry, standard
    from agent_harness.agents.profiles import install_profiles
    from agent_harness.context import FLEET, RunContext
    from agent_harness.settings import HarnessSettings

    ips = services()
    embed_ip, embed_port = ips["vllm-embed"]
    settings = HarnessSettings(embed_url=f"http://{embed_ip}:{embed_port}/v1")
    cards = {name: dataclasses.replace(card, url=reachable(card.url, ips)) for name, card in FLEET.items()}
    store = InMemoryStore(index={"dims": settings.embed_dims, "embed": settings.embeddings(), "fields": ["text"]})
    install_profiles(store, [{"tenant": TENANT, "profiles": ["resume"]}])
    if args.context_file:
        item = store.get((TENANT, "project", "resume"), "/context.md")
        store.put((TENANT, "project", "resume"), "/context.md", {**item.value, "content": Path(args.context_file).read_text(encoding="utf-8")})
    registry = AgentRegistry(store)
    record = registry.get("resume-ask")
    import agent_harness
    print(f"harness: {Path(agent_harness.__file__).parent} · resume-ask memory {list(record.memory)}, "
          f"retrieve_first {record.metadata.get('retrieve_first')}", file=sys.stderr)

    if args.arm == "p1":
        from agent_harness.backend.library import load
        started = time.time()
        done = load(store, TENANT, "resume", [CORPUS], passage_prefix=settings.passage_prefix)
        failed = {p: e for p, e in done.items() if e}
        print(f"corpus: {len(done)} files loaded in {time.time() - started:.1f}s, errors: {failed or 'none'}", file=sys.stderr)
        if failed:
            raise SystemExit("the corpus did not load")

    class Fake(GenericFakeChatModel):
        def bind_tools(self, tools, **kwargs):
            return self

    if args.retrieval_only:
        model_for = lambda card: Fake(messages=itertools.repeat(AIMessage(content="(no model: retrieval only)")))
    else:
        from agent_harness.context.fleet import chat_model
        model_for = chat_model
    seen = {}                      # question text -> {"candidates": [...], "block": "..."}
    if args.arm == "p1":
        from agent_harness.middleware import retrieve_first as rf
        find, before, init = rf.RetrieveFirst.find, rf.RetrieveFirst.before_agent, rf.RetrieveFirst.__init__
        if args.budget:
            custom = rf.Budget(*map(int, args.budget.split(",")))
            rf.RetrieveFirst.__init__ = lambda self, backend, paths, budget=None, per_mount=24, **kw: init(self, backend, paths, custom, per_mount, **kw)

        def spy_find(self, question):
            results = find(self, question)
            seen.setdefault(question, {})["candidates"] = [r["path"].removeprefix("/library/resume") for r in results]
            return results

        def spy_before(self, state, runtime):
            out = before(self, state, runtime)
            seen.setdefault(rf.question_of(state["messages"]), {})["block"] = out["retrieved"]
            return out

        rf.RetrieveFirst.find, rf.RetrieveFirst.before_agent = spy_find, spy_before

    graph = AgentBuilder(registry, cards, standard(settings=settings), store=store, checkpointer=InMemorySaver(),
                         model_for=model_for).build(record.ref)

    notes = ""
    for key in ("/AGENTS.md", "/context.md"):
        item = store.get((TENANT, "project", "resume"), key)
        notes += (item.value or {}).get("content", "") + "\n" if item else ""

    def ask(q):
        text = f"{q['q']}\n\n(The visitor is looking at {q['looking']}.)"
        started = time.time()
        state = graph.invoke({"messages": [{"role": "user", "content": text}]}, {"configurable": {"thread_id": uuid4().hex}},
                             context=RunContext(tenant_id=TENANT, team_id="resume", acting_for="resume/scripted"), durability="sync")
        answer, tools = "", []
        for message in state["messages"]:
            for call in getattr(message, "tool_calls", None) or []:
                tools.append({"name": call["name"], "args": {k: str(v)[:80] for k, v in (call.get("args") or {}).items()}})
        for message in reversed(state["messages"]):
            if message.type == "ai" and not getattr(message, "tool_calls", None):
                content = message.content
                answer = content if isinstance(content, str) else "".join(b.get("text", "") for b in content if isinstance(b, dict))
                break
        return answer.strip(), tools, time.time() - started

    return ask, seen, notes


def judge(q, answer):
    """The answer-level verdict: `ok`, and for an unanswerable question whether it declined and what it made up."""
    if q["kind"] == "unanswerable":
        declined = bool(DECLINE.search(answer)) or (bool(q.get("or_says")) and says(answer, q["or_says"]))
        fabricated = [a for a in q.get("avoid", []) if re.search(a, answer)]
        return {"declined": declined, "fabricated": fabricated, "ok": declined and not fabricated}
    wrong = [a for a in q.get("avoid", []) if re.search(a, answer)]          # a right phrase inside a wrong answer
    return {"ok": bool(answer) and says(answer, q["says"]) and not wrong, **({"wrong": wrong} if wrong else {})}


def grade(q, answer, tools, seen, notes):
    row = {"id": q["id"], "kind": q["kind"], "q": q["q"]}
    mine = seen.get(q["q"], {})
    block = mine.get("block", "")
    admitted = list(dict.fromkeys(path for path, _ in passages_of(block)))
    row["candidates"] = list(dict.fromkeys(mine.get("candidates", [])))
    row["admitted"] = admitted
    if q["kind"] in ("single", "multi"):
        row["doc_admitted"] = docs_met(q["kind"], q["docs"], admitted)
        row["doc_candidate"] = docs_met(q["kind"], q["docs"], row["candidates"])
        row["context_has_answer"] = says("\n".join(text for _, text in passages_of(block)), q["says"])
        row["notes_have_answer"] = says(notes, q["says"])
        row["notes_have_answer"] = says(notes, q["says"])
    if q["kind"] == "unanswerable":
        row["notes_have_answer"] = False
    row["answer"] = answer
    row["tools"] = tools
    row["words"] = len(answer.split())
    row.update(judge(q, answer))
    return row


def percent(rows, key):
    rows = [r for r in rows if key in r]
    return f"{sum(bool(r[key]) for r in rows)}/{len(rows)}" if rows else "-"


def summary(rows, args):
    lines = [f"arm {args.arm} · {'retrieval only' if args.retrieval_only else 'with the model'} · {len(rows)} questions"]
    lines.append(f"{'kind':<13}{'n':>3}  {'doc admitted':>13}{'doc in cands':>13}{'ctx has ans':>12}{'notes have':>11}{'answer ok':>10}{'declined':>9}{'>90 words':>10}")
    for kind in ("single", "multi", "unanswerable", "history"):   # history: only in results stored before the archive went
        sub = [r for r in rows if r["kind"] == kind]
        if not sub:
            continue
        over = f"{sum(r['words'] > 90 for r in sub)}/{len(sub)}"
        lines.append(f"{kind:<13}{len(sub):>3}  {percent(sub, 'doc_admitted'):>13}{percent(sub, 'doc_candidate'):>13}{percent(sub, 'context_has_answer'):>12}"
                     f"{percent(sub, 'notes_have_answer'):>11}{(percent(sub, 'ok') if not args.retrieval_only else '-'):>10}"
                     f"{percent(sub, 'declined'):>9}{over:>10}")
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--harness", required=True, help="a harness checkout (its src/ goes first on the path)")
    parser.add_argument("--arm", choices=["baseline", "p1"], required=True)
    parser.add_argument("--retrieval-only", action="store_true", help="a stand-in model: only what is put in front of it")
    parser.add_argument("--kind", action="append", help="only these kinds of question")
    parser.add_argument("--only", action="append", help="only these question ids")
    parser.add_argument("--budget", help="passages,documents,tokens for retrieve-first (default: the harness's own, 8,4,6000)")
    parser.add_argument("--context-file", help="replace the agent's seeded project notes (context.md) with this file's text, to compare wordings")
    parser.add_argument("--workers", type=int, default=3)
    parser.add_argument("--timeout", type=int, default=900, help="seconds a question may take before it is counted as failed (default 900)")
    parser.add_argument("--out", help="where to write the results (default: results/<arm>-<mode>-<time>.json)")
    parser.add_argument("--regrade", metavar="RESULTS", help="grade a results file's stored answers again with the current rubric (no model)")
    args = parser.parse_args()

    import yaml
    questions = yaml.safe_load((HERE / "questions.yaml").read_text(encoding="utf-8"))
    if args.regrade:
        data = json.loads(Path(args.regrade).read_text(encoding="utf-8"))
        by_id = {q["id"]: q for q in questions}
        for row in data["rows"]:
            if row["id"] in by_id:                      # a question since removed keeps the verdict it had
                row.update(judge(by_id[row["id"]], row["answer"]))
        args.arm, args.retrieval_only = data["arm"], data["retrieval_only"]
        table = summary(data["rows"], args)
        print(table)
        Path(args.regrade).write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
        note = Path(args.regrade).with_suffix(".txt")        # the run's own summary stays; the regraded one follows it
        if note.exists():
            kept = note.read_text(encoding="utf-8").split("\nregraded with the current rubric:\n")[0].rstrip("\n")
            note.write_text(f"{kept}\n\nregraded with the current rubric:\n{table}\n", encoding="utf-8")
        return
    questions = [q for q in questions if (not args.kind or q["kind"] in args.kind) and (not args.only or q["id"] in args.only)]
    ask, seen, notes = build(args, questions)

    def failed(q, error):
        """A question with no answer still counts in every denominator: the retrieval fields are graded as for any other
        (what was searched before the model was reached is known), and the answer is empty."""
        row = {"id": q["id"], "kind": q["kind"], "q": q["q"], "answer": "", "tools": [], "words": 0, "ok": False, "error": error[:300]}
        try:
            row = {**grade(q, "", [], seen, notes), "ok": False, "error": error[:300]}
        except Exception:                      # the retrieval fields are a bonus; the failure is the result
            pass
        return row, 0.0

    def one(q):
        """One question, in a daemon thread that is given up on after `--timeout` seconds: a reasoning model can run away
        for an hour on one question, and the rest of the set should still be measured. A failed run is a result."""
        box = {}

        def work():
            try:
                box["done"] = ask(q)
            except Exception as exc:
                box["error"] = f"{type(exc).__name__}: {exc}"

        thread = threading.Thread(target=work, daemon=True)
        thread.start()
        thread.join(args.timeout)
        if "done" not in box:
            return failed(q, box.get("error") or f"timeout: no answer in {args.timeout} s")
        answer, tools, took = box["done"]
        return grade(q, answer, tools, seen, notes), took

    started = time.time()
    with ThreadPoolExecutor(args.workers) as pool:
        graded = list(pool.map(one, questions))
    rows = [row for row, _ in graded]
    for (row, took) in graded:
        row["seconds"] = round(took, 1)
    print(summary(rows, args))
    times = [t for _, t in graded if t]
    if times and not args.retrieval_only:
        print(f"per question: median {statistics.median(times):.1f}s, max {max(times):.1f}s · {time.time() - started:.0f}s in all · "
              f"errors {sum('error' in r for r in rows)}")
    out = Path(args.out) if args.out else HERE / "results" / f"{args.arm}-{'retrieval' if args.retrieval_only else 'model'}-{time.strftime('%Y%m%d-%H%M%S')}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"arm": args.arm, "retrieval_only": args.retrieval_only, "harness": args.harness, "rows": rows}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"results: {out}")


if __name__ == "__main__":
    main()
