#!/usr/bin/env python3
"""Let headless checks from this host through Cloudflare Access to the lab sites and the estate console.

Creates one Access service token ("spark-host-checks", 1 year) and adds a Service Auth policy for it to
lab.quantlay.world, lab.axis-learning.app and estate.quantlay.world only. Production apps are untouched.
Safe to rerun: an existing token file or policy is reused, never replaced.

Needs ~/.env/cloudflare.env (API_TOKEN) with Access: Apps and Policies Edit + Access: Service Tokens Edit.
Writes ~/.env/cloudflare-access-checks.env (0600). Secrets are never printed.
"""
import json
import os
import urllib.error
import urllib.request

ENV = os.path.expanduser("~/.env")
OUT = os.path.join(ENV, "cloudflare-access-checks.env")
TARGETS = ("lab.quantlay.world", "lab.axis-learning.app", "estate.quantlay.world")
POLICY = "Host checks (service token)"


def read_env(path):
    out = {}
    for line in open(path):
        if "=" in line and not line.lstrip().startswith("#"):
            k, v = line.strip().split("=", 1)
            out[k] = v
    return out


TOK = read_env(os.path.join(ENV, "cloudflare.env"))["API_TOKEN"]


def cf(path, method="GET", body=None):
    req = urllib.request.Request(
        "https://api.cloudflare.com/client/v4" + path, method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": "Bearer " + TOK, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        return json.load(e)


def must(res, what):
    if not res.get("success"):
        raise SystemExit(f"{what} failed: {res.get('errors')}")
    return res["result"]


def status(url, headers):
    # Cloudflare answers Python's default user agent with 403 before Access runs, so send curl's.
    req = urllib.request.Request(url, headers={"User-Agent": "curl/8.5.0", **headers})

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k):
            return None

    try:
        with urllib.request.build_opener(NoRedirect).open(req, timeout=20) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code


aid = must(cf("/zones?name=quantlay.world"), "zone lookup")[0]["account"]["id"]

if os.path.exists(OUT):
    creds = read_env(OUT)
    print("token file exists, reusing", OUT)
else:
    r = must(cf(f"/accounts/{aid}/access/service_tokens", "POST",
                {"name": "spark-host-checks", "duration": "8760h"}), "service token create")
    fd = os.open(OUT, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write('# Cloudflare Access service token "spark-host-checks" (1 year).\n'
                f"# Admits headless checks from this host to {', '.join(TARGETS)}.\n"
                "# Send as headers CF-Access-Client-Id / CF-Access-Client-Secret, only to those hosts.\n"
                f"CF_ACCESS_CLIENT_ID={r['client_id']}\nCF_ACCESS_CLIENT_SECRET={r['client_secret']}\n"
                f"CF_ACCESS_TOKEN_ID={r['id']}\n")
    creds = read_env(OUT)
    print("token created, expires", r.get("expires_at"), "; saved", OUT)

tid = creds["CF_ACCESS_TOKEN_ID"]
apps = [a for a in must(cf(f"/accounts/{aid}/access/apps?per_page=100"), "app list") if a.get("domain") in TARGETS]
for ap in apps:
    policies = must(cf(f"/accounts/{aid}/access/apps/{ap['id']}/policies"), "policy list")
    if any(r.get("service_token", {}).get("token_id") == tid for p in policies for r in p.get("include", [])):
        print(f"  {ap['domain']:24} policy already there")
        continue
    must(cf(f"/accounts/{aid}/access/apps/{ap['id']}/policies", "POST", {
        "name": POLICY, "decision": "non_identity",
        "precedence": max([p.get("precedence", 0) for p in policies] + [0]) + 1,
        "include": [{"service_token": {"token_id": tid}}]}), f"policy add on {ap['domain']}")
    print(f"  {ap['domain']:24} policy added")

headers = {"CF-Access-Client-Id": creds["CF_ACCESS_CLIENT_ID"], "CF-Access-Client-Secret": creds["CF_ACCESS_CLIENT_SECRET"]}
for host in TARGETS:
    print(f"  https://{host}/  without token {status(f'https://{host}/', {})}  with token {status(f'https://{host}/', headers)}")
