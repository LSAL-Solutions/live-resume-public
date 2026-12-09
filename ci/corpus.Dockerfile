# Ask's documents as an image: the notes (corpus/) at /corpus and the repositories' docs (ci/sync_docs.py, after its safety
# pass) at /docs-corpus, each file dated by the commit that last changed it. The loader reads a file's date from git and, where
# there is no git, from its modification time. dates.sh (written by the ingest workflow) sets those times: the notes' from
# this repository's history, the docs' from the times the sync gave them. The Job resume-library in quantlay-infra
# (platform/agent-harness/17-resume-library.yaml) copies both directories out of the image and loads each into its library
# (`resume`, `resume-docs`) with the agent server's own loader. Built and promoted by .github/workflows/ingest.yml; nothing is
# built by hand.
FROM node:22-bookworm-slim
COPY corpus /corpus
COPY docs-corpus /docs-corpus
COPY dates.sh /tmp/dates.sh
RUN sh /tmp/dates.sh && rm /tmp/dates.sh
