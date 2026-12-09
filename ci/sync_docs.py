#!/usr/bin/env python3
"""Fetch the documentation of the repositories listed in corpus-sources.yaml into a directory the harness's loader can
load as the library `resume-docs`:

    python3 ci/sync_docs.py --out docs-corpus                    # CI: a token per repository from ci/app_token.py
    python3 ci/sync_docs.py --out /tmp/docs-corpus --token-from-gh   # on a laptop: gh's own token

For each source it takes the default branch's head commit, selects the files corpus-sources.yaml's globs name, and
writes them at `<out>/<project>/<path>`, each file's modification time set to the date of the last commit that touched
it (the loader reads a file's `as_of` from its last git commit, else its modification time, and there is no git history
here). The output is deterministic: the same commits give the same bytes, so a reload of an unchanged repository changes
nothing.

The site is public, so a safety pass runs over every selected file before anything is written:

  redacted to `[internal]`     private IPv4 addresses (10/8, 172.16/12, 192.168/16, 100.64/10), cluster-internal
                               hostnames (*.svc, *.svc.cluster.local, *.internal, *.local, *.lan), e-mail addresses,
                               OpenBao/Vault paths (kv/..., secret/...)
  the whole file left out      anything credential-like: API keys and tokens (Anthropic, LangSmith, GitHub, Slack, AWS,
                               OpenAI-style, NVIDIA, Hugging Face, Google, Stripe, JWTs, Bearer values), private key
                               blocks, `password=`/`secret=`/`token=`/`api_key=` with a value (a placeholder such as
                               `<password>`, `$PASSWORD` or `AUTH0_M2M_SECRET` is not a value), and a file that is not
                               UTF-8 text

Nothing is written unless every repository was read: a source that cannot be read (the CI App is not installed on it, or
the glob selects nothing) fails the run, naming it, so `--prune` never drops a project because one fetch went wrong.

Besides the documents it writes, in the output directory (the loader's `manifest.yaml` marks them `public: false`, so
none of them is loaded):
  SOURCES.json       repository, branch, commit and date for each project
  SYNC_REPORT.json   every redaction count, every file excluded and why, per file (never a matched value)
  SYNC_REPORT.md     the same for people; also appended to $GITHUB_STEP_SUMMARY when it is set
  manifest.yaml      the loader's exceptions for the files above
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

API = "https://api.github.com"
PLACEHOLDER = "[internal]"
HERE = Path(__file__).resolve().parent
DEFAULT_SOURCES = HERE.parent / "corpus-sources.yaml"
GENERATED = ("SOURCES.json", "SYNC_REPORT.json", "SYNC_REPORT.md")      # written beside the documents; never loaded


class SyncError(Exception):
    """A run that must stop, saying why (and which repository)."""


# --------------------------------------------------------------------------------------------- the safety pass

_OCTET = r"(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)"
IPV4 = re.compile(rf"(?<![\w.])({_OCTET})\.({_OCTET})\.{_OCTET}\.{_OCTET}(?![\w])(?!\.\d)(?:/\d{{1,2}}(?!\d))?(?::\d{{1,5}}(?!\d))?")
_LABEL = r"[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?"
HOST = re.compile(rf"(?<![\w.-])(?:{_LABEL}\.)+(?:svc(?:\.cluster(?:\.local)?)?|internal|local|lan)(?![\w-])(?!\.\w)(?::\d{{1,5}}(?!\d))?", re.I)
EMAIL = re.compile(r"(?<![\w.+-])[A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z][A-Za-z0-9-]*(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?![\w-])")
_SEGMENT = r"(?:[\w*<>$-]|\.(?=[\w*<>$-])|\{[^}\s]*\})"
BAO_PATH = re.compile(rf"(?<![\w./-])(?:kv|secret)/(?:{_SEGMENT}|/)+")
# The CLI's other spelling: `bao kv put -mount=kv quantlay/prod/stripe ...` names the path after the mount flag.
BAO_MOUNTED = re.compile(rf"(?:(?<=-mount=kv )|(?<=-mount=secret ))(?:{_SEGMENT}|/)+")
# A person's home directory on a host (/home/<user>), which names the operator's account and machine layout.
HOME_DIR = re.compile(r"(?<![\w.-])/home/[A-Za-z0-9._-]+(?=/|\b)")


def _private(match: re.Match) -> bool:
    first, second = int(match.group(1)), int(match.group(2))
    return (first == 10 or (first == 172 and 16 <= second <= 31) or (first == 192 and second == 168)
            or (first == 100 and 64 <= second <= 127))


# (rule name, pattern, may this match be redacted?) in the order they run: a path before an address inside it
REDACTIONS = (
    ("openbao-path", BAO_PATH, None),
    ("openbao-path", BAO_MOUNTED, None),
    ("home-dir", HOME_DIR, None),
    ("email", EMAIL, None),
    ("private-ip", IPV4, _private),
    ("internal-host", HOST, None),
)

_SECRET_WORD = r"(?:password|passwd|secret|token|api[_-]?key)"
_ASSIGNED = re.compile(rf"(?<![A-Za-z0-9])(?:[A-Za-z0-9_.-]*[_.-])?{_SECRET_WORD}[\"']?[ \t]*(?P<sep>[=:])[ \t]*[\"']?(?P<value>[^\s\"'`;,)\]}}]{{4,}})", re.I)
_ENV_NAME = re.compile(r"[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+")
_FILLER = re.compile(r"(?:your|my|the|an?|some|example|sample|dummy|fake|test|changeme|change-me|placeholder|redacted|todo|tbd|none|null|true|false|"
                     r"secret|password|token|required|optional|empty|unset|x{3,})(?:[-_.].*)?", re.I)


def _placeholder(value: str) -> bool:
    """True when what follows `password=` is not a value: a template, a reference, a variable's name or filler."""
    value = value.strip("\"'")
    if not value or value[0] in "<$%{[(*.…@#!-" or "…" in value or "..." in value or "<" in value:
        return True
    if _ENV_NAME.fullmatch(value) or len(set(value)) <= 2 or _FILLER.fullmatch(value):
        return True
    return BAO_PATH.fullmatch(value) is not None                    # a pointer to a secret, not the secret


def _assigned(match: re.Match) -> bool:
    value = match.group("value")
    if _placeholder(value):
        return False
    if match.group("sep") == "=":
        return True
    return len(value) >= 8 and any(c.isdigit() for c in value) and any(c.isalpha() for c in value)   # `password: ` in prose


def _looks_real(match: re.Match) -> bool:
    return len(set(match.group(0)[8:])) >= 6                         # past the prefix, not `sk-ant-xxxxxxxxxxxx`


# (rule name, pattern, does this match count?)
CREDENTIALS = (
    ("anthropic-key", re.compile(r"\bsk-ant-[A-Za-z0-9_-]{16,}"), _looks_real),
    ("openai-style-key", re.compile(r"\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}"), _looks_real),
    ("langsmith-key", re.compile(r"\blsv2_[A-Za-z0-9_]{20,}"), _looks_real),
    ("github-token", re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})"), _looks_real),
    ("slack-token", re.compile(r"\bxox[abeoprs]-[A-Za-z0-9-]{10,}"), _looks_real),
    ("aws-access-key", re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"), _looks_real),
    ("nvidia-key", re.compile(r"\bnvapi-[A-Za-z0-9_-]{20,}"), _looks_real),
    ("huggingface-token", re.compile(r"\bhf_[A-Za-z0-9]{30,}"), _looks_real),
    ("google-api-key", re.compile(r"\bAIza[0-9A-Za-z_-]{35}"), _looks_real),
    ("stripe-key", re.compile(r"\b(?:[sr]k_(?:live|test)|whsec)_[A-Za-z0-9]{16,}"), _looks_real),
    ("jwt", re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}"), None),
    ("bearer-value", re.compile(r"\bBearer[ \t]+[A-Za-z0-9._~+/=-]{24,}"), _looks_real),
    ("private-key-block", re.compile(r"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----"), None),
    ("private-key-body", re.compile(r"\bMII[BCEFGHI][A-Za-z0-9+/=]{100,}"), None),
    ("assigned-secret", _ASSIGNED, _assigned),
)


@dataclass
class Scan:
    """What the safety pass made of one file: its text with the redactions made, how many of each, or why it is left out."""

    text: str = ""
    redactions: dict = field(default_factory=dict)
    left_out: list = field(default_factory=list)       # [(rule, line)]: a credential-like match; the text is then unusable


def credentials_in(text: str) -> list:
    """`[(rule, line)]` for each credential-like match in `text`, never the matched text itself."""
    found = []
    for rule, pattern, counts in CREDENTIALS:
        for match in pattern.finditer(text):
            if counts is None or counts(match):
                found.append((rule, text.count("\n", 0, match.start()) + 1))
    return sorted(found, key=lambda item: (item[1], item[0]))


def redact(text: str) -> tuple:
    """`(text with each private address, internal hostname, e-mail address and OpenBao path replaced, {rule: count})`."""
    counts: dict = {}
    for rule, pattern, allowed in REDACTIONS:
        def replace(match, rule=rule, allowed=allowed):
            if allowed is not None and not allowed(match):
                return match.group(0)
            counts[rule] = counts.get(rule, 0) + 1
            return PLACEHOLDER
        text = pattern.sub(replace, text)
    return text, dict(sorted(counts.items()))


def scan(data: bytes) -> Scan:
    """The safety pass over one file's bytes: credentials leave the whole file out, everything else is redacted."""
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return Scan(left_out=[("not-utf8-text", 0)])
    found = credentials_in(text)
    if found:
        return Scan(left_out=found)
    text, counts = redact(text)
    return Scan(text=text, redactions=counts)


# ------------------------------------------------------------------------------------------------- the sources

def glob_regex(pattern: str) -> re.Pattern:
    """A repository-relative glob as a regular expression: `*` and `?` stay in one folder, `**/` is any folders (or none),
    a trailing `**` is anything. Case-insensitive."""
    out, i = [], 0
    while i < len(pattern):
        if pattern.startswith("**/", i):
            out.append("(?:.*/)?")
            i += 3
        elif pattern.startswith("**", i):
            out.append(".*")
            i += 2
        elif pattern[i] == "*":
            out.append("[^/]*")
            i += 1
        elif pattern[i] == "?":
            out.append("[^/]")
            i += 1
        else:
            out.append(re.escape(pattern[i]))
            i += 1
    return re.compile("".join(out) + r"\Z", re.I)


@dataclass(frozen=True)
class Rule:
    glob: str
    why: str
    regex: re.Pattern


@dataclass(frozen=True)
class Source:
    repo: str
    project: str
    branch: str | None
    include: tuple
    exclude: tuple      # of Rule


def _rules(entries, where: str) -> tuple:
    rules = []
    for entry in entries or ():
        if not isinstance(entry, dict) or not entry.get("glob") or not str(entry.get("why") or "").strip():
            raise SyncError(f"{where}: each exclude is {{glob, why}}; a reason is required: {entry!r}")
        rules.append(Rule(entry["glob"], str(entry["why"]).strip(), glob_regex(entry["glob"])))
    return tuple(rules)


def load_sources(path: Path = DEFAULT_SOURCES) -> list:
    """The sources in corpus-sources.yaml, checked."""
    try:
        import yaml
    except ImportError:
        raise SyncError("PyYAML is needed to read corpus-sources.yaml (pip install pyyaml; the harness's loader brings it)") from None
    raw = yaml.safe_load(Path(path).read_text(encoding="utf-8")) or {}
    defaults = raw.get("defaults") or {}
    base_include = tuple(defaults.get("include") or ())
    base_exclude = _rules(defaults.get("exclude"), "defaults")
    sources, seen = [], set()
    for entry in raw.get("sources") or ():
        repo, project = entry.get("repo", ""), entry.get("project", "")
        if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repo):
            raise SyncError(f"a source's repo is owner/name: {repo!r}")
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]*", project):
            raise SyncError(f"{repo}: project is a folder name of letters, digits, - and _: {project!r}")
        if project in seen:
            raise SyncError(f"two sources have the project {project!r}")
        seen.add(project)
        include = tuple(entry.get("include") or base_include)
        if not include:
            raise SyncError(f"{repo}: no include globs (defaults.include or the source's own)")
        sources.append(Source(repo, project, entry.get("branch"), include,
                              base_exclude + _rules(entry.get("exclude"), repo)))
    if not sources:
        raise SyncError(f"{path}: no sources")
    return sources


def select(paths, source: Source) -> tuple:
    """`(selected, excluded)` for a repository's file paths: the paths the include globs name and no exclude removes,
    and `[(path, why)]` for those an exclude removed, both sorted."""
    includes = [glob_regex(g) for g in source.include]
    selected, excluded = [], []
    for path in sorted(paths):
        if not any(r.match(path) for r in includes):
            continue
        rule = next((r for r in source.exclude if r.regex.match(path)), None)
        if rule is None:
            selected.append(path)
        else:
            excluded.append((path, rule.why))
    return selected, excluded


# ------------------------------------------------------------------------------------------------------ GitHub

class GitHub:
    """GitHub's REST API as one repository's token sees it; `transport(url, token)` returns parsed JSON (tests give one)."""

    def __init__(self, token: str, transport=None):
        self.token, self.transport = token, transport or self._urllib

    @staticmethod
    def _urllib(url: str, token: str):
        request = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json",
                                                        "X-GitHub-Api-Version": "2022-11-28"})
        for attempt in range(4):
            try:
                with urllib.request.urlopen(request, timeout=60) as response:   # noqa: S310 (GitHub's API)
                    return json.loads(response.read())
            except urllib.error.HTTPError as error:
                if error.code in (429, 500, 502, 503, 504) and attempt < 3:
                    import time
                    time.sleep(2 ** attempt)
                    continue
                raise SyncError(f"{url}: {error.code} {error.reason}") from None
            except urllib.error.URLError as error:
                raise SyncError(f"{url}: {error.reason}") from None

    def get(self, path: str):
        return self.transport(f"{API}{path}", self.token)


def _utc(stamp: str) -> datetime:
    return datetime.fromisoformat(stamp.replace("Z", "+00:00")).astimezone(timezone.utc)


def _noon(stamp: str) -> float:
    """Noon UTC of a commit's date: a file's `as_of` is a date, and noon keeps it the same date in any time zone."""
    day = _utc(stamp).date()
    return datetime(day.year, day.month, day.day, 12, tzinfo=timezone.utc).timestamp()


@dataclass
class Snapshot:
    """One repository at one commit: its commit, and the selected files' bytes and last-commit times."""

    source: Source
    branch: str
    commit: str
    date: str
    selected: list
    excluded: list                                          # [(path, why)]
    files: dict = field(default_factory=dict)               # path -> (bytes, noon UTC of its last commit's date, as a timestamp)


def snapshot(source: Source, token: str, transport=None, workers: int = 8) -> Snapshot:
    gh = GitHub(token, transport)
    repo = source.repo
    branch = source.branch or gh.get(f"/repos/{repo}")["default_branch"]
    head = gh.get(f"/repos/{repo}/commits/{urllib.parse.quote(branch, safe='')}")
    sha, date = head["sha"], head["commit"]["committer"]["date"]
    tree = gh.get(f"/repos/{repo}/git/trees/{head['commit']['tree']['sha']}?recursive=1")
    if tree.get("truncated"):
        raise SyncError("the tree is too large for one listing (GitHub truncated it)")
    blobs = {item["path"]: item["sha"] for item in tree["tree"] if item["type"] == "blob"}
    selected, excluded = select(blobs, source)
    if not selected:
        raise SyncError(f"its include globs select no file at {branch} {sha[:7]} (a wrong glob would empty the project)")

    def fetch(path: str):
        blob = gh.get(f"/repos/{repo}/git/blobs/{blobs[path]}")
        if blob.get("encoding") != "base64":
            raise SyncError(f"{path}: blob encoding {blob.get('encoding')!r}")
        last = gh.get(f"/repos/{repo}/commits?sha={sha}&path={urllib.parse.quote(path)}&per_page=1")
        return path, base64.b64decode(blob["content"]), (last[0]["commit"]["committer"]["date"] if last else date)

    with ThreadPoolExecutor(max_workers=workers) as pool:
        files = {path: (data, _noon(stamp)) for path, data, stamp in pool.map(fetch, selected)}
    return Snapshot(source, branch, sha, date, selected, excluded, files)


def mint(repo: str, token_from_gh: bool) -> str:
    """A read-only token for one repository: the CI App's (ci/app_token.py), or the one `gh` is signed in with."""
    command = ["gh", "auth", "token"] if token_from_gh else [sys.executable, str(HERE / "app_token.py"), repo]
    try:
        done = subprocess.run(command, capture_output=True, text=True, timeout=120)
    except (OSError, subprocess.SubprocessError) as error:
        raise SyncError(f"could not run {command[0]}: {error}") from None
    token = done.stdout.strip()
    if done.returncode != 0 or not token:
        raise SyncError(f"no token: {(done.stderr.strip() or done.stdout.strip() or 'no output')[:300]}")
    if os.environ.get("GITHUB_ACTIONS") == "true":
        print(f"::add-mask::{token}")
    return token


# ----------------------------------------------------------------------------------------------------- the run

_UNSAFE = re.compile(r"[^A-Za-z0-9._-]+")


def stored_name(path: str) -> str:
    """The path as the loader will keep it (`backend.documents.file_name`, part by part): what is written is what is cited."""
    return "/".join(_UNSAFE.sub("-", part).strip("-.") or "file" for part in path.split("/"))


def build(snapshots: list) -> dict:
    """The safety pass over every snapshot: `{"files": {stored path: (text, time)}, "sources": ..., "report": ...}`.
    Pure; writes nothing."""
    files, sources, projects = {}, {}, {}
    for snap in snapshots:
        project, kept = snap.source.project, {}
        entry = {"repo": snap.source.repo, "branch": snap.branch, "commit": snap.commit, "date": snap.date,
                 "selected": len(snap.selected), "kept": 0,
                 "excluded_by_rule": [{"path": p, "why": why} for p, why in snap.excluded],
                 "excluded_by_safety": [], "redactions": {}, "files": {}}
        for path in snap.selected:
            data, when = snap.files[path]
            result = scan(data)
            if result.left_out:
                rules = sorted({rule for rule, _ in result.left_out})
                entry["excluded_by_safety"].append({"path": path, "rules": rules,
                                                    "lines": sorted({line for _, line in result.left_out if line})})
                continue
            where = f"{project}/{stored_name(path)}"
            if where in files:
                raise SyncError(f"{snap.source.repo}: {path} and another file are kept at the same library path {where}")
            files[where] = (result.text, when)
            for rule, n in result.redactions.items():
                entry["redactions"][rule] = entry["redactions"].get(rule, 0) + n
            entry["files"][path] = {"stored_as": where, "as_of": datetime.fromtimestamp(when, timezone.utc).date().isoformat(),
                                    "bytes": len(result.text.encode()), "redactions": result.redactions}
            entry["kept"] += 1
        entry["redactions"] = dict(sorted(entry["redactions"].items()))
        projects[project] = entry
        sources[project] = {k: entry[k] for k in ("repo", "branch", "commit", "date")} | {"files": entry["kept"]}
    totals = {"projects": len(projects), "selected": sum(p["selected"] for p in projects.values()),
              "kept": sum(p["kept"] for p in projects.values()),
              "excluded_by_rule": sum(len(p["excluded_by_rule"]) for p in projects.values()),
              "excluded_by_safety": sum(len(p["excluded_by_safety"]) for p in projects.values()),
              "redactions": {}}
    for p in projects.values():
        for rule, n in p["redactions"].items():
            totals["redactions"][rule] = totals["redactions"].get(rule, 0) + n
    totals["redactions"] = dict(sorted(totals["redactions"].items()))
    return {"files": files, "sources": dict(sorted(sources.items())), "report": {"totals": totals, "projects": dict(sorted(projects.items()))}}


def markdown(report: dict) -> str:
    """The report for people: what was kept, what was left out and why, what was redacted."""
    totals = report["totals"]
    lines = ["## Docs synced for Ask (`resume-docs`)", "",
             f"{totals['kept']} documents from {totals['projects']} repositories; {totals['excluded_by_rule']} left out by "
             f"corpus-sources.yaml, {totals['excluded_by_safety']} left out by the safety pass, "
             f"{sum(totals['redactions'].values())} redactions to `{PLACEHOLDER}`.", "",
             "| Project | Repository | Commit | Kept (of those matched) | Excluded (rule) | Excluded (safety) | Redactions |", "|---|---|---|---|---|---|---|"]
    for project, p in report["projects"].items():
        redactions = ", ".join(f"{n} {rule}" for rule, n in p["redactions"].items()) or "none"
        lines.append(f"| {project} | {p['repo']} | `{p['commit'][:7]}` | {p['kept']} of {p['selected'] + len(p['excluded_by_rule'])} "
                     f"| {len(p['excluded_by_rule'])} | {len(p['excluded_by_safety'])} | {redactions} |")
    safety = [(project, e) for project, p in report["projects"].items() for e in p["excluded_by_safety"]]
    lines += ["", "### Left out by the safety pass (something credential-like; the value is never printed)", ""]
    lines += [f"- `{project}/{e['path']}`: {', '.join(e['rules'])}" + (f" (line {', '.join(map(str, e['lines']))})" if e["lines"] else "")
              for project, e in safety] or ["- none"]
    lines += ["", "### Left out by corpus-sources.yaml", ""]
    for project, p in report["projects"].items():
        lines += [f"- `{project}/{e['path']}`: {e['why']}" for e in p["excluded_by_rule"]]
    if not totals["excluded_by_rule"]:
        lines.append("- none")
    worst = sorted(((n, project, path) for project, p in report["projects"].items() for path, f in p["files"].items()
                    if (n := sum(f["redactions"].values()))), reverse=True)[:8]
    lines += ["", "### Most redacted documents", ""] + ([f"- `{project}/{path}`: {n}" for n, project, path in worst] or ["- none"])
    return "\n".join(lines) + "\n"


def manifest(files: dict) -> str:
    """The loader's exceptions for what is written beside the documents, as YAML (JSON is YAML): not loaded."""
    return "# Generated by ci/sync_docs.py: the files that report the sync are not documents.\n" + "".join(
        f"{json.dumps('/' + name)}:\n  public: false\n" for name in GENERATED)


def write(out: Path, built: dict) -> None:
    """Replace `out` with the built corpus. Only an empty or missing directory, or an earlier sync's, is replaced."""
    if out.exists():
        if not out.is_dir() or (any(out.iterdir()) and not (out / "SOURCES.json").is_file()):
            raise SyncError(f"{out} exists and is not an earlier sync's output (no SOURCES.json); not overwriting it")
        shutil.rmtree(out)
    out.mkdir(parents=True)
    for where, (text, when) in sorted(built["files"].items()):
        target = out / where
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text, encoding="utf-8", newline="")
        os.utime(target, (when, when))
    (out / "SOURCES.json").write_text(json.dumps(built["sources"], indent=2, sort_keys=True) + "\n", encoding="utf-8")
    (out / "SYNC_REPORT.json").write_text(json.dumps(built["report"], indent=2, sort_keys=True) + "\n", encoding="utf-8")
    (out / "SYNC_REPORT.md").write_text(markdown(built["report"]), encoding="utf-8")
    (out / "manifest.yaml").write_text(manifest(built["files"]), encoding="utf-8")


def sync(sources: list, out: Path, *, token_from_gh: bool = False, mint_token=None, transport=None) -> dict:
    """Read every source, run the safety pass, and only then write `out`. Raises SyncError naming every repository that
    could not be read."""
    mint_token = mint_token or mint
    problems, snapshots, shared = [], [], None
    for source in sources:
        try:
            if token_from_gh:
                shared = shared or mint_token(source.repo, True)
                token = shared
            else:
                token = mint_token(source.repo, False)
            snapshots.append(snapshot(source, token, transport))
        except SyncError as error:
            problems.append(f"{source.repo}: {error}")
    if problems:
        raise SyncError(f"could not read {len(problems)} of {len(sources)} repositories; nothing was written:\n  " + "\n  ".join(problems))
    built = build(snapshots)
    write(out, built)
    return built


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Sync the repositories' docs into a directory the harness's loader loads as resume-docs.")
    parser.add_argument("--sources", type=Path, default=DEFAULT_SOURCES, help="default: corpus-sources.yaml beside ci/")
    parser.add_argument("--out", type=Path, required=True, help="the directory to write (replaced if it is an earlier sync's)")
    parser.add_argument("--token-from-gh", action="store_true", help="read with `gh auth token` instead of the CI App's tokens (local runs)")
    args = parser.parse_args(argv)
    try:
        built = sync(load_sources(args.sources), args.out, token_from_gh=args.token_from_gh)
    except SyncError as error:
        print(f"sync_docs: {error}", file=sys.stderr)
        return 1
    summary = markdown(built["report"])
    print(summary)
    target = os.environ.get("GITHUB_STEP_SUMMARY")
    if target:
        with open(target, "a", encoding="utf-8") as handle:
            handle.write(summary)
    return 0


if __name__ == "__main__":
    sys.exit(main())
