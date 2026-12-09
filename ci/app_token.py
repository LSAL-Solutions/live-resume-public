#!/usr/bin/env python3
"""Print a read-only token for one repository, minted by the CI GitHub App (env QUANTLAY_CI_APP_ID and
QUANTLAY_CI_APP_KEY, projected into the runner pods from OpenBao, as ci/promote.py uses them).

The ingest workflow installs the harness from its private repository with it:

    python3 ci/app_token.py LSAL-Solutions/agent-harness

The token can read that repository's contents and nothing else, and lasts an hour. The App has to be installed on the
repository; if it is not, this says so.
"""

import json
import os
import sys
import time
import urllib.error
import urllib.request

API = "https://api.github.com"


def call(url: str, token: str, body: dict | None = None) -> dict:
    request = urllib.request.Request(url, method="POST" if body is not None else "GET", data=json.dumps(body).encode() if body is not None else None,
                                     headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"})
    try:
        with urllib.request.urlopen(request, timeout=30) as response:  # noqa: S310 (GitHub's API)
            return json.loads(response.read() or b"{}")
    except urllib.error.HTTPError as error:
        sys.exit(f"{url}: {error.code} {error.reason}")


def main() -> None:
    if len(sys.argv) != 2 or "/" not in sys.argv[1]:
        sys.exit("usage: app_token.py <owner>/<repo>")
    repo = sys.argv[1]
    app_id, key = os.environ.get("QUANTLAY_CI_APP_ID"), os.environ.get("QUANTLAY_CI_APP_KEY")
    if not app_id or not key:
        sys.exit("QUANTLAY_CI_APP_ID / QUANTLAY_CI_APP_KEY are not set on this runner")
    import jwt  # PyJWT with cryptography: the workflow installs it, the plain runner image has neither

    now = int(time.time())
    app = jwt.encode({"iat": now - 60, "exp": now + 540, "iss": app_id}, key, algorithm="RS256")
    installation = call(f"{API}/repos/{repo}/installation", app).get("id")
    if not installation:
        sys.exit(f"the CI App is not installed on {repo}")
    minted = call(f"{API}/app/installations/{installation}/access_tokens", app,
                  {"repositories": [repo.split("/", 1)[1]], "permissions": {"contents": "read"}})
    print(minted["token"])


if __name__ == "__main__":
    main()
