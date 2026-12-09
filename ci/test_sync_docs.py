"""Tests for ci/sync_docs.py: no network (a fake GitHub), no database, no harness.

    python3 -m unittest discover -s ci -p "test_*.py"
"""

import base64
import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sync_docs as sd  # noqa: E402

try:
    import yaml  # noqa: F401
    HAVE_YAML = True
except ImportError:
    HAVE_YAML = False


# ------------------------------------------------------------------------------------------ the safety pass

class Redaction(unittest.TestCase):
    def redacted(self, text):
        return sd.redact(text)

    def test_private_addresses_in_all_four_ranges(self):
        text = "a 10.43.1.23 b 172.16.0.1 c 172.31.255.254 d 192.168.4.85 e 100.64.0.1 f 100.127.255.255"
        out, counts = self.redacted(text)
        self.assertEqual(out, "a [internal] b [internal] c [internal] d [internal] e [internal] f [internal]")
        self.assertEqual(counts, {"private-ip": 6})

    def test_addresses_outside_the_private_ranges_stay(self):
        for kept in ("8.8.8.8", "172.15.0.1", "172.32.0.1", "192.169.1.1", "100.63.255.255", "100.128.0.1", "127.0.0.1",
                     "0.0.0.0", "10.0.0.256", "v10.1.2.3", "10.1.2.3.4", "1.10.0.0.1"):
            self.assertEqual(self.redacted(f"at {kept} now")[0], f"at {kept} now", kept)

    def test_a_cidr_block_and_a_port_go_with_the_address(self):
        out, counts = self.redacted("pods 10.42.0.0/16, api http://10.43.1.23:8602/v1 and 192.168.4.0/24.")
        self.assertEqual(out, "pods [internal], api http://[internal]/v1 and [internal].")
        self.assertEqual(counts, {"private-ip": 3})

    def test_cluster_hostnames_in_each_form(self):
        text = ("llm.svc  vllm-omni.llm.svc.cluster.local:8000  agent-server.harness.internal  registry.local:5000/x "
                "nas.lan  http://s3.datalake.svc.cluster.local/bucket")
        out, counts = self.redacted(text)
        self.assertEqual(out, "[internal]  [internal]  [internal]  [internal]/x [internal]  http://[internal]/bucket")
        self.assertEqual(counts, {"internal-host": 6})

    def test_names_that_only_look_like_hostnames_stay(self):
        for kept in (".env.local", "settings.local.json", "pkg/internal/x.go", "agent_harness.backend.internal", "localhost",
                     "docs.example.com", "quantlay.world", "foo.localhost", "a.svcs", "internal.example.com"):
            self.assertEqual(self.redacted(f"see {kept} here")[0], f"see {kept} here", kept)

    def test_email_addresses(self):
        out, counts = self.redacted("write leo.c+ask@example.com or Privacy@Axis-Learning.app, not nobody@localhost")
        self.assertEqual(out, "write [internal] or [internal], not nobody@localhost")
        self.assertEqual(counts, {"email": 2})

    def test_things_with_an_at_sign_that_are_not_addresses_stay(self):
        for kept in ("curve@1x.png", "hyperframes@0.8.143", "144@0.00", "@types/node", "postgres@127.0.0.1", "image@sha256:abcd"):
            self.assertEqual(self.redacted(f"see {kept} here")[0], f"see {kept} here", kept)

    def test_openbao_and_vault_paths(self):
        text = ("keys in `kv/axis/<env>/postgres`, `secret/data/app`, kv/axis/{prod,lab}/auth0, kv/app/lab/ and kv/platform/ops/s3."
                " Not https://x.test/kv/y, not mkv/z, not a/secret/b, not kv or secret.")
        out, counts = self.redacted(text)
        self.assertEqual(out, "keys in `[internal]`, `[internal]`, [internal], [internal] and [internal]."
                              " Not https://x.test/kv/y, not mkv/z, not a/secret/b, not kv or secret.")
        self.assertEqual(counts, {"openbao-path": 5})

    def test_a_path_after_the_mount_flag_is_an_openbao_path(self):
        out, counts = self.redacted("bao kv put -mount=kv quantlay/prod/stripe KEY=- and -mount=secret app/x; not -mount=kvx a/b")
        self.assertEqual(out, "bao kv put -mount=kv [internal] KEY=- and -mount=secret [internal]; not -mount=kvx a/b")
        self.assertEqual(counts, {"openbao-path": 2})

    def test_home_directories_name_no_account(self):
        out, counts = self.redacted("run /home/leoc619/infra/x.sh, see `/home/ci-user/.cache` and cd /home/bob; not /homework/a or x/home/y")
        self.assertEqual(out, "run [internal]/infra/x.sh, see `[internal]/.cache` and cd [internal]; not /homework/a or x/home/y")
        self.assertEqual(counts, {"home-dir": 3})

    def test_each_rule_is_counted_apart_and_lines_do_not_move(self):
        text = "one 10.0.0.1\ntwo a@b.example and kv/x/y\n\nfour svc.cluster.local\n"
        out, counts = self.redacted(text)
        self.assertEqual(out.count("\n"), text.count("\n"))
        self.assertEqual(counts, {"email": 1, "internal-host": 1, "openbao-path": 1, "private-ip": 1})

    def test_text_without_any_is_returned_as_it_was(self):
        text = "# A title\n\nNothing to hide: `npm run dev` on :4321.\n"
        self.assertEqual(self.redacted(text), (text, {}))


class Credentials(unittest.TestCase):
    def rules(self, text):
        return {rule for rule, _ in sd.credentials_in(text)}

    def test_each_kind_of_key_and_token(self):
        cases = {
            "anthropic-key": "ANTHROPIC_API_KEY=sk-ant-api03-Zk3JqW9xR7tLm2Pv8NbHc5Yd",
            "openai-style-key": "key sk-proj-Zk3JqW9xR7tLm2Pv8NbHc5YdA1sD4fG6hJ8k",
            "langsmith-key": "LANGSMITH_API_KEY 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",
            "github-token": "token ghp_Zk3JqW9xR7tLm2Pv8NbHc5YdA1sD4fG6hJ8k",
            "github-token ": "github_pat_11ABCDEFG0Zk3JqW9xR7tLm_2Pv8NbHc5YdA1sD4fG6hJ8kLmNpQrStUv",
            "slack-token": "xoxb-1234567890-abcdefghijkl",
            "aws-access-key": "AKIAIOSFODNN7EXAMPLE",
            "nvidia-key": "nvapi-Zk3JqW9xR7tLm2Pv8NbHc5YdA1sD4fG6hJ8kLmNpQ",
            "huggingface-token": "hf_Zk3JqW9xR7tLm2Pv8NbHc5YdA1sD4fG6hJ8k",
            "google-api-key": "AIzaSyZk3JqW9xR7tLm2Pv8NbHc5YdA1sD4fG6h",
            "stripe-key": "sk_live_Zk3JqW9xR7tLm2Pv8NbHc5Yd",
            "jwt": "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk",
            "bearer-value": "Authorization: Bearer 8f4b2c9d7e1a3b5c6d8e9f0a1b2c3d4e",
            "private-key-block": "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXk=\n-----END OPENSSH PRIVATE KEY-----",
            "private-key-body": "MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7VJTUt9Us8cKjMzEfYyjiWA4R4/M2bS1GB4t7NXp98C3SC6dVMvDuictGeurT8jNbvJZHtCSuYEvuNMoSfm76oqFvAp8Gy0iz5sxjZmSnXyCdPEovGhLa0VzMaQ8s+CLOyS56YyCFGeJZ",
            "assigned-secret": "DB_PASSWORD=hunter2hunter2",
        }
        for rule, text in cases.items():
            self.assertIn(rule.strip(), self.rules(text), rule)

    def test_password_and_secret_with_a_value(self):
        for text in ("password=correcthorsebattery", 'secret = "s3cr3tvalue"', "client_secret=abCdEf12GhIjKl", "api_key=0123456789abcdef",
                     '"password": "hunter2hunter2"', "token: 4f8a1c9e2b7d", "X-Auth-Token=abcdef123456"):
            self.assertIn("assigned-secret", self.rules(text), text)

    def test_a_placeholder_is_not_a_value(self):
        for text in ("password=<the keystore password>", "storePassword=<the key password>", "Password={!WORK_API_PASSWORD}",
                     "password=$DB_PASSWORD", "password=${PASSWORD}", "client_secret=AUTH0_M2M_SECRET", "password=…", "password=...",
                     "secret=changeme", "password=your-password", "password=xxxxxxxx", "token=REDACTED", "secret=kv/axis/prod/auth0",
                     "password: required", "secret: pipeline-db-writer-<env>", "token: the access token", "max_tokens=4096",
                     "tokens: 20,480", "token_policies=quantlay-prod-write", "secretName: web", "the password is rotated monthly"):
            self.assertEqual(self.rules(text), set(), text)

    def test_the_prefix_of_a_key_without_a_key_is_not_a_key(self):
        for text in ("API keys start with `sk-ant-` and `lsv2_`", "a ghp_ token", "keys like AKIA are AWS's", "sk-ant-xxxxxxxxxxxxxxxxxxxx",
                     "xoxb-", "Bearer <token>", "Bearer $TOKEN", "the bearer of a token", "-----BEGIN CERTIFICATE-----"):
            self.assertEqual(self.rules(text), set(), text)

    def test_the_line_is_reported_and_the_value_is_not(self):
        text = "line one\nline two\nGH=ghp_Zk3JqW9xR7tLm2Pv8NbHc5YdA1sD4fG6hJ8k\n"
        found = sd.credentials_in(text)
        self.assertEqual(found, [("github-token", 3)])
        result = sd.scan(text.encode())
        self.assertEqual(result.left_out, [("github-token", 3)])
        self.assertNotIn("ghp_", repr(result))

    def test_a_credential_leaves_the_whole_file_and_nothing_is_redacted_in_it(self):
        result = sd.scan(b"host 10.0.0.1\nsecret=abcdef123456\n")
        self.assertEqual(result.text, "")
        self.assertEqual(result.redactions, {})
        self.assertEqual(result.left_out, [("assigned-secret", 2)])

    def test_a_file_that_is_not_text_is_left_out(self):
        self.assertEqual(sd.scan(b"\xff\xfe\x00binary").left_out, [("not-utf8-text", 0)])

    def test_a_clean_file_is_redacted_and_kept(self):
        result = sd.scan("Reach it at 10.1.2.3 or ask a@b.example.\n".encode())
        self.assertEqual((result.text, result.redactions, result.left_out),
                         ("Reach it at [internal] or ask [internal].\n", {"email": 1, "private-ip": 1}, []))


# ------------------------------------------------------------------------------------------ the sources

SOURCES_YAML = """
defaults:
  include: ["**/README*.md", "docs/**/*.md"]
  exclude:
    - {glob: "**/skills/**", why: "vendored skills"}
    - {glob: "**/*incident*", why: "incident write-up"}
sources:
  - repo: acme/alpha
    project: alpha
    exclude:
      - {glob: "docs/private/**", why: "not for visitors"}
  - repo: acme/beta
    project: beta
"""


class Selecting(unittest.TestCase):
    def source(self, include=("**/README*.md", "docs/**/*.md"), exclude=()):
        rules = tuple(sd.Rule(g, w, sd.glob_regex(g)) for g, w in exclude)
        return sd.Source("acme/x", "x", None, tuple(include), rules)

    def test_globs(self):
        match = lambda glob, path: bool(sd.glob_regex(glob).match(path))     # noqa: E731
        self.assertTrue(match("**/README*.md", "README.md"))
        self.assertTrue(match("**/README*.md", "a/b/README.zh.md"))
        self.assertTrue(match("**/README*.md", "a/readme.md"))
        self.assertFalse(match("**/README*.md", "a/READMEmd"))
        self.assertTrue(match("docs/**/*.md", "docs/a.md"))
        self.assertTrue(match("docs/**/*.md", "docs/a/b/c.md"))
        self.assertFalse(match("docs/**/*.md", "src/docs/a.md"))
        self.assertFalse(match("docs/**/*.md", "docs/a.txt"))
        self.assertTrue(match("**/skills/**", "src/x/skills/y/README.md"))
        self.assertTrue(match("**/skills/**", "skills/README.md"))
        self.assertFalse(match("**/skills/**", "src/myskills/README.md"))
        self.assertTrue(match("docs/*-html/**", "docs/Home-html/README.md"))
        self.assertFalse(match("docs/*.md", "docs/a/b.md"))
        self.assertTrue(match("a?.md", "ab.md"))
        self.assertFalse(match("a.md", "axmd"))

    def test_selected_and_excluded_with_the_reason(self):
        source = self.source(exclude=[("**/skills/**", "vendored"), ("docs/old/**", "superseded")])
        paths = ["README.md", "docs/a.md", "docs/old/b.md", "src/skills/x/README.md", "src/app/README.md", "src/app/main.py", "notes.md"]
        selected, excluded = sd.select(paths, source)
        self.assertEqual(selected, ["README.md", "docs/a.md", "src/app/README.md"])
        self.assertEqual(excluded, [("docs/old/b.md", "superseded"), ("src/skills/x/README.md", "vendored")])

    @unittest.skipUnless(HAVE_YAML, "PyYAML")
    def test_the_file_is_read_and_checked(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "s.yaml"
            path.write_text(SOURCES_YAML)
            alpha, beta = sd.load_sources(path)
            self.assertEqual((alpha.repo, alpha.project, alpha.branch), ("acme/alpha", "alpha", None))
            self.assertEqual([r.glob for r in alpha.exclude], ["**/skills/**", "**/*incident*", "docs/private/**"])
            self.assertEqual([r.glob for r in beta.exclude], ["**/skills/**", "**/*incident*"])
            bad = {
                "a reason is required": "defaults: {include: ['**/README*.md']}\nsources:\n  - {repo: a/b, project: p, exclude: [{glob: 'x/**'}]}\n",
                "repo is owner/name": "defaults: {include: ['**/README*.md']}\nsources:\n  - {repo: nope, project: p}\n",
                "two sources have the project": "defaults: {include: ['**/README*.md']}\nsources:\n  - {repo: a/b, project: p}\n  - {repo: a/c, project: p}\n",
                "project is a folder name": "defaults: {include: ['**/README*.md']}\nsources:\n  - {repo: a/b, project: '../p'}\n",
                "no include globs": "sources:\n  - {repo: a/b, project: p}\n",
                "no sources": "defaults: {include: ['**/README*.md']}\n",
            }
            for message, text in bad.items():
                path.write_text(text)
                with self.assertRaisesRegex(sd.SyncError, message):
                    sd.load_sources(path)

    @unittest.skipUnless(HAVE_YAML, "PyYAML")
    def test_the_shipped_sources_name_the_seven_repositories(self):
        sources = sd.load_sources()
        self.assertEqual({s.repo for s in sources}, {f"LSAL-Solutions/{n}" for n in (
            "agent-harness", "agent-protocol", "quantlay", "quantlay-infra", "live-resume", "estate-dashboard", "axis-study")})
        for source in sources:                                       # what the owner's rules exclude by default
            selected, excluded = sd.select(["README.md", "docs/THIRD_PARTY_NOTICES.md", "docs/campaigns/x/plan.md", "docs/CHANGELOG.md",
                                            "docs/SPARK2_INCIDENT_1.md", "docs/postmortem-3.md", "src/pkg/skills/a/README.md",
                                            "third_party/x/README.md", "node_modules/x/README.md", "docs/memory/a.md", "docs/notes/b.md"], source)
            self.assertEqual(selected, ["README.md"], source.repo)
            self.assertTrue(all(why for _, why in excluded))


# ------------------------------------------------------------------------------ the whole run, on a fake GitHub

def b64(text):
    return base64.b64encode(text.encode() if isinstance(text, str) else text).decode()


class FakeGitHub:
    """The API calls sync_docs makes, over `repos`: {repo: {"branch", "commit", "date", "files": {path: (content, last commit date)}}}."""

    def __init__(self, repos, truncated=False):
        self.repos, self.truncated, self.calls = repos, truncated, []

    def __call__(self, url, token):
        self.calls.append((url, token))
        path = url[len(sd.API):]
        route, _, query = path.partition("?")
        parts = route.strip("/").split("/")
        repo = "/".join(parts[1:3])
        data, rest = self.repos[repo], parts[3:]
        sha = {name: f"blob{i}" for i, name in enumerate(sorted(data["files"]))}
        if not rest:
            return {"default_branch": data["branch"]}
        if rest == ["commits", data["branch"]]:
            return {"sha": data["commit"], "commit": {"committer": {"date": data["date"]}, "tree": {"sha": "tree1"}}}
        if rest == ["git", "trees", "tree1"]:
            return {"truncated": self.truncated, "tree": [{"path": "docs", "type": "tree", "sha": "t"}]
                    + [{"path": name, "type": "blob", "sha": s} for name, s in sha.items()]}
        if rest[:2] == ["git", "blobs"]:
            name = next(n for n, s in sha.items() if s == rest[2])
            return {"encoding": "base64", "content": b64(data["files"][name][0])}
        if rest == ["commits"]:
            wanted = dict(item.split("=", 1) for item in query.split("&"))
            from urllib.parse import unquote
            return [{"commit": {"committer": {"date": data["files"][unquote(wanted["path"])][1]}}}]
        raise AssertionError(f"unexpected call {url}")


ALPHA = {"branch": "main", "commit": "a" * 40, "date": "2026-12-01T10:00:00Z", "files": {
    "README.md": ("# Alpha\n\nRuns on 10.43.1.23 and vllm.llm.svc.cluster.local:8000.\n", "2026-11-20T23:30:00Z"),
    "docs/Design Notes.md": ("# Design\n\nMail ask@alpha.example. Secrets in kv/alpha/prod/db.\n", "2026-10-02T01:15:00Z"),
    "docs/INCIDENT-1.md": ("# Incident\n", "2026-10-03T00:00:00Z"),
    "docs/leaky.md": ("# Leaky\n\nexport GH=ghp_Zk3JqW9xR7tLm2Pv8NbHc5YdA1sD4fG6hJ8k\nand host 10.0.0.9\n", "2026-10-04T00:00:00Z"),
    "src/app.py": ("print('x')\n", "2026-10-05T00:00:00Z"),
}}
BETA = {"branch": "main", "commit": "b" * 40, "date": "2026-12-02T10:00:00Z", "files": {
    "README.md": ("# Beta\n\nNothing private.\n", "2026-09-30T12:00:00Z"),
}}


def fake_mint(repo, token_from_gh):
    return f"token-for-{repo}"


@unittest.skipUnless(HAVE_YAML, "PyYAML")
class Syncing(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.tmp_path = Path(self.tmp.name)
        (self.tmp_path / "s.yaml").write_text(SOURCES_YAML)
        self.sources = sd.load_sources(self.tmp_path / "s.yaml")
        self.out = self.tmp_path / "docs-corpus"

    def run_sync(self, repos=None, **kw):
        fake = FakeGitHub(repos or {"acme/alpha": ALPHA, "acme/beta": BETA}, kw.pop("truncated", False))
        built = sd.sync(self.sources, self.out, mint_token=kw.pop("mint_token", fake_mint), transport=fake, **kw)
        return built, fake

    def tree(self):
        return {str(p.relative_to(self.out)): p.read_bytes() for p in sorted(self.out.rglob("*")) if p.is_file()}

    def test_the_documents_are_written_redacted_and_dated_from_their_last_commit(self):
        self.run_sync()
        files = self.tree()
        self.assertEqual(sorted(files), ["SOURCES.json", "SYNC_REPORT.json", "SYNC_REPORT.md", "alpha/README.md",
                                         "alpha/docs/Design-Notes.md", "beta/README.md", "manifest.yaml"])
        self.assertEqual(files["alpha/README.md"].decode(), "# Alpha\n\nRuns on [internal] and [internal].\n")
        self.assertEqual(files["alpha/docs/Design-Notes.md"].decode(), "# Design\n\nMail [internal]. Secrets in [internal].\n")
        stamp = lambda name: datetime.fromtimestamp((self.out / name).stat().st_mtime, timezone.utc)   # noqa: E731
        self.assertEqual(stamp("alpha/README.md"), datetime(2026, 11, 20, 12, tzinfo=timezone.utc))      # 23:30Z is still the 20th
        self.assertEqual(stamp("alpha/docs/Design-Notes.md"), datetime(2026, 10, 2, 12, tzinfo=timezone.utc))
        self.assertEqual(stamp("beta/README.md"), datetime(2026, 9, 30, 12, tzinfo=timezone.utc))

    def test_sources_json_has_the_commit_and_date_of_each_project(self):
        self.run_sync()
        sources = json.loads((self.out / "SOURCES.json").read_text())
        self.assertEqual(sources["alpha"], {"repo": "acme/alpha", "branch": "main", "commit": "a" * 40, "date": "2026-12-01T10:00:00Z", "files": 2})
        self.assertEqual(sources["beta"]["commit"], "b" * 40)

    def test_the_report_counts_every_redaction_and_names_every_exclusion(self):
        built, _ = self.run_sync()
        report = json.loads((self.out / "SYNC_REPORT.json").read_text())
        alpha = report["projects"]["alpha"]
        self.assertEqual(alpha["redactions"], {"email": 1, "internal-host": 1, "openbao-path": 1, "private-ip": 1})
        self.assertEqual(alpha["excluded_by_rule"], [{"path": "docs/INCIDENT-1.md", "why": "incident write-up"}])
        self.assertEqual(alpha["excluded_by_safety"], [{"path": "docs/leaky.md", "rules": ["github-token"], "lines": [3]}])
        self.assertEqual((alpha["selected"], alpha["kept"]), (3, 2))
        self.assertEqual(alpha["files"]["docs/Design Notes.md"]["stored_as"], "alpha/docs/Design-Notes.md")
        self.assertEqual(report["totals"], {"projects": 2, "selected": 4, "kept": 3, "excluded_by_rule": 1, "excluded_by_safety": 1,
                                            "redactions": {"email": 1, "internal-host": 1, "openbao-path": 1, "private-ip": 1}})
        markdown = (self.out / "SYNC_REPORT.md").read_text()
        for expected in ("docs/INCIDENT-1.md", "incident write-up", "docs/leaky.md", "github-token", "line 3", "1 email"):
            self.assertIn(expected, markdown)

    def test_no_secret_and_no_redacted_value_is_in_anything_written(self):
        self.run_sync()
        everything = b"\n".join(self.tree().values()).decode()
        for leaked in ("ghp_", "Zk3JqW9x", "10.43.1.23", "10.0.0.9", "ask@alpha.example", "kv/alpha", "svc.cluster.local"):
            self.assertNotIn(leaked, everything, leaked)

    def test_the_step_summary_is_appended_when_github_sets_one(self):
        summary = self.tmp_path / "summary.md"
        fake = FakeGitHub({"acme/alpha": ALPHA, "acme/beta": BETA})
        with mock.patch.dict(os.environ, {"GITHUB_STEP_SUMMARY": str(summary)}), mock.patch.object(sd, "load_sources", return_value=self.sources), \
                mock.patch.object(sd, "mint", fake_mint), mock.patch.object(sd.GitHub, "_urllib", staticmethod(fake)):
            with contextlib.redirect_stdout(io.StringIO()) as printed:
                self.assertEqual(sd.main(["--out", str(self.out)]), 0)
        self.assertIn("Left out by the safety pass", printed.getvalue())
        self.assertIn("Left out by the safety pass", summary.read_text())
        self.assertIn("docs/leaky.md", summary.read_text())

    def test_the_loaders_manifest_keeps_the_reports_out_of_the_library(self):
        self.run_sync()
        manifest = (self.out / "manifest.yaml").read_text()
        import yaml
        self.assertEqual(yaml.safe_load(manifest), {f"/{name}": {"public": False} for name in sd.GENERATED})

    def test_a_run_twice_is_byte_for_byte_the_same(self):
        def state():
            documents = [n for n in self.tree() if n not in sd.GENERATED + ("manifest.yaml",)]
            return self.tree(), {n: (self.out / n).stat().st_mtime for n in documents}
        self.run_sync()
        first = state()
        self.run_sync()
        self.assertEqual(state(), first)

    def test_an_earlier_syncs_files_that_are_gone_are_gone(self):
        self.run_sync()
        self.assertTrue((self.out / "beta/README.md").exists())
        self.sources = self.sources[:1]
        self.run_sync()
        self.assertFalse((self.out / "beta").exists())

    def test_a_directory_that_is_not_an_earlier_sync_is_not_overwritten(self):
        self.out.mkdir()
        (self.out / "mine.txt").write_text("keep")
        with self.assertRaisesRegex(sd.SyncError, "not overwriting"):
            self.run_sync()
        self.assertEqual((self.out / "mine.txt").read_text(), "keep")

    def test_each_repository_is_read_with_its_own_token(self):
        _, fake = self.run_sync()
        for url, token in fake.calls:
            repo = "acme/alpha" if "/repos/acme/alpha" in url else "acme/beta"
            self.assertEqual(token, f"token-for-{repo}", url)

    def test_the_local_token_is_asked_for_once(self):
        asked = []
        _, fake = self.run_sync(token_from_gh=True, mint_token=lambda repo, gh: asked.append((repo, gh)) or "gh-token")
        self.assertEqual(asked, [("acme/alpha", True)])
        self.assertEqual({token for _, token in fake.calls}, {"gh-token"})

    def test_a_repository_the_app_is_not_installed_on_fails_naming_it_and_nothing_is_written(self):
        def mint_token(repo, gh):
            if repo == "acme/beta":
                raise sd.SyncError("no token: the CI App is not installed on acme/beta")
            return "t"
        with self.assertRaises(sd.SyncError) as caught:
            self.run_sync(mint_token=mint_token)
        message = str(caught.exception)
        self.assertIn("acme/beta: no token: the CI App is not installed on acme/beta", message)
        self.assertIn("1 of 2", message)
        self.assertNotIn("acme/alpha:", message)
        self.assertFalse(self.out.exists())

    def test_every_unreadable_repository_is_named_at_once(self):
        def mint_token(repo, gh):
            raise sd.SyncError("no token: the CI App is not installed on " + repo)
        with self.assertRaises(sd.SyncError) as caught:
            self.run_sync(mint_token=mint_token)
        self.assertIn("acme/alpha: no token", str(caught.exception))
        self.assertIn("acme/beta: no token", str(caught.exception))

    def test_a_tree_github_truncated_fails(self):
        with self.assertRaisesRegex(sd.SyncError, "truncated"):
            self.run_sync(truncated=True)
        self.assertFalse(self.out.exists())

    def test_a_glob_that_selects_nothing_fails_rather_than_emptying_the_project(self):
        empty = {"branch": "main", "commit": "c" * 40, "date": "2026-12-01T00:00:00Z", "files": {"src/app.py": ("x", "2026-12-01T00:00:00Z")}}
        with self.assertRaisesRegex(sd.SyncError, "select no file"):
            self.run_sync({"acme/alpha": ALPHA, "acme/beta": empty})
        self.assertFalse(self.out.exists())

    def test_two_files_that_the_loader_would_keep_at_one_path_fail(self):
        clash = dict(BETA, files={"README.md": ("# B\n", "2026-09-30T12:00:00Z"), "docs/a b.md": ("# 1\n", "2026-09-30T12:00:00Z"),
                                  "docs/a-b.md": ("# 2\n", "2026-09-30T12:00:00Z")})
        with self.assertRaisesRegex(sd.SyncError, "same library path beta/docs/a-b.md"):
            self.run_sync({"acme/alpha": ALPHA, "acme/beta": clash})

    def test_the_loaders_own_file_name_rule_is_the_one_used(self):
        self.assertEqual(sd.stored_name("docs/Home — mobile 390-html/README.md"), "docs/Home-mobile-390-html/README.md")
        self.assertEqual(sd.stored_name("a/.hidden/b.md"), "a/hidden/b.md")


class Tokens(unittest.TestCase):
    def test_the_app_token_script_failing_is_reported_with_its_message(self):
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "app_token.py").write_text(
                "import sys\nsys.exit('the CI App is not installed on ' + sys.argv[1])\n")
            with mock.patch.object(sd, "HERE", Path(tmp)):
                with self.assertRaisesRegex(sd.SyncError, "no token: the CI App is not installed on acme/x"):
                    sd.mint("acme/x", False)

    def test_a_token_is_masked_in_github_actions(self):
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "app_token.py").write_text("print('ghs_secret123')\n")
            with mock.patch.object(sd, "HERE", Path(tmp)), mock.patch.dict(os.environ, {"GITHUB_ACTIONS": "true"}), \
                    mock.patch("builtins.print") as printed:
                self.assertEqual(sd.mint("acme/x", False), "ghs_secret123")
            printed.assert_called_once_with("::add-mask::ghs_secret123")

    def test_the_real_app_token_script_says_what_the_runner_lacks(self):
        env = {k: v for k, v in os.environ.items() if not k.startswith("QUANTLAY_CI_APP")}
        done = subprocess.run([sys.executable, str(Path(sd.__file__).with_name("app_token.py")), "acme/x"], capture_output=True, text=True, env=env)
        self.assertNotEqual(done.returncode, 0)
        self.assertIn("QUANTLAY_CI_APP_ID", done.stderr)


if __name__ == "__main__":
    unittest.main()
