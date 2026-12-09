# 022 — Ask answers from documents: a vector library ranked by the Euler–Frenet retriever

Status: PARTLY SUPERSEDED (2026-10-26) by [023](023-ask-retrieval-system-spec.md): the lab ruled out porting the Euler–Frenet
ranker (Phases 2–4 here). Still valid: the ground facts, Phase 0, and Phase 1's library mount and ingestion, which 023 built (agent-harness#143, served
as `resume-ask@6`; the corpus and its load are in 023's "On main"). Phases 2–4 here are not built, and won't be.
Repos touched: `LSAL-Solutions/agent-harness` (most of the work), `live-resume` (the corpus and its ingestion),
`quantlay-infra` (only if ingestion runs as a cluster Job).

## Goal

Ask (`resume-ask` on the agent server) should answer visitors from documents the owner ingests: résumé, case
studies, design notes, READMEs, write-ups. Retrieval should use the Euler–Frenet trajectory logic from StateBlock,
not plain nearest-neighbour search, **if it measures better** (see Phase 4).

## What exists today (verified 2026-10-26)

| Piece | State | Where |
|---|---|---|
| Vector database | **Already deployed.** The agent server's LangGraph `PostgresStore` has a pgvector index (`APS_STORE_INDEX=agent_harness.backend.store:server_index`), embedded by `vllm-embed` (Nemotron-3-Embed-1B, 1,024 of 2,048 dims, Matryoshka). `vllm-embed` is 1/1 in `llm`. | infra `platform/agent-harness/12-agent-server.yaml:141-144`, `platform/llm/34-vllm-embed.yaml` |
| Searchable files | `VectorBackend`: files as stock store items, each text file cut into ~1,200-char passages, passages embedded, `search()` → `{path, lines, text, score}` | agent-harness `src/agent_harness/backend/vectors.py` |
| Offline loader | `python -m agent_harness.backend.library <tenant> <corpus> <files>` writes a read-only, searchable `/library/<corpus>/` | `backend/library.py` |
| Model-facing search | `search_knowledge` over every searchable mount (`BackendRetriever` → `HarnessBackend.search`) | `retrieval/harness_retrieval.py`, `agents/capabilities.py` |
| The résumé's agent | `resume-ask`, tenant `resume-visitors`, memory `["project"]` only. `"libraries": ["resume"]` in its profile loads the **skill** library (`/skills/resume/`), not a searchable corpus. **So today it has no vector search at all.** | harness `agent_profiles/profiles.json` (`resume`), infra `12-agent-server.yaml:672` |
| Résumé fallback | `/api/ask` with the static `ASK_SYSTEM` notes when the agent server is unreachable | live-resume `src/lib/ask-notes.ts`, `src/pages/api/ask.ts` |

So the "vector DB" is not a new database. The work is to give `resume-ask` a corpus mount, a loader with
metadata, and the Euler–Frenet ranker on top of pgvector.

## The Euler–Frenet logic (sources)

| Source | Where | Use |
|---|---|---|
| C++ original | `~/builds/trtllm-stateblock-quantlay-residency/cpp/tensorrt_llm/batch_manager/stateBlockTensorNativeSessionMemory.cpp`: `EulerFrenetTensorRetriever::retrieve` (l. 2906), `nodeActionTerms` (l. 1533), `edgeField` (l. 1589), `SessionTrajectoryIndexBuilder::buildFromMetadata` (l. 2594), `AttentionBudgetRouter::assign` (after `retrieve`); config + structs in the header (`TensorNativeSessionMemoryConfig` l. 184, `FrenetRetrievalMetrics` l. 420) | the full scoring terms, edge rules, selection caps and attention modes |
| Python port (deleted) | agent-harness git: `git show 1b67be2^:src/agent_harness/kernel/euler_frenet.py` (160 lines; `EvidenceNode`, `EvidenceEdge`, `rank_evidence`, `replay_ranking`); its tests `git show 1b67be2^:tests/test_euler_evidence.py` | **the starting point**: already Python, bounded, validated |
| Design caution | `docs/STATEBLOCK_MASTER_LIVING_ROADMAP_AUDIT.md:2799` in the StateBlock tree: "Reuse only when trajectory benefit is measured" | why Phase 4 is a gate, not a formality |

### The algorithm, in one place

For each candidate node `x` (a coordinate) against the query `q`:

1. **Graph field** `g` = Σ over the node's outgoing edges of `weight · (neighbour − x)`; a `contradicts` edge has sign −1.
2. **Initial attraction** `f = 1.0·(q − x) + 0.35·g`, plus `0.45·q` when the node is in the visitor's current project
   (C++) or is a correction (Python port; the two differ, see the decisions below).
3. **Euler steps** (6 steps, size 0.25): `t = unit(f)`; `curvature += |t − t_prev|` from step 2 on; `x ← x + 0.25·t`;
   `f = (q − x) + 0.5·g`. Then `curvature /= 6`.
4. **Frenet-style metrics**: tangent `unit(x_end − x_0)`; normal `unit(q) − tangent`. This normal is a query-direction proxy,
   not an orthonormal Frenet frame; the Python port says so, and the plan keeps that wording honest.
   Basin energy is `|q − x_end|`. Route coherence is `1 − basin/(|q|+1)`, clamped to [0, 1]. Agreement is `(cos(x_0, q)+1)/2`.
   Destructive overlap is `max(0, −cos(q, g))`, or 1 if the node is contradicted.
5. **Score** = reward − cost:
   - reward = agreement + 0.15·(same project) + 0.35·(correction) + 0.05·salience + edge rewards (supports 0.50 out / 0.35 in,
     corrects 0.45 out / 0.12 in, lineage 0.18, summarizes/expands 0.12) + 0.10·coherence
   - cost = 0.75·staleness + 0.25·duplicate + 0.35·(1 − authority) + 1.25·cost + 0.90·contradicted (+10 if not allowed)
     + 0.20·curvature + 0.20·(1 − agreement) + 0.15·time-jump + source-switch (0.25 per edge) + 0.65·contradicts edges
     + 0.25·(tokens / token budget)
6. **Select** in score order, under a node cap and a page (document) cap. A node whose page didn't make the page cap is dropped.
7. **Mode** per selected node:
   - `cold_no_load` if its score is below 0 or it isn't allowed;
   - `contradiction_negative_basin_check` if it is contradicted or its destructive overlap is above 0.55;
   - `dense_local` if its score is at least 0.78 and its curvature is below 0.25;
   - `sparse_anchor_expansion` if its score is at least 0.55;
   - `linear_selected_span_scan` or `summary_only` if its score is at least 0.25;
   - else `summary_only`.

**Edges the C++ index builder makes** (`buildFromMetadata`, at most 64 out-edges per node):

| Edge kind | Weight |
|---|---|
| Temporal adjacency, to nodes within 8 places | 0.20/(j−i) forward, ×0.5 back |
| Semantic proximity, top 16 by cosine | 0.25·cos |
| Same entity, source or project | 0.30 |
| Lineage | 0.35 |
| Cites | 0.55 |
| Supports | 0.60 |
| Summarizes or expands | 0.40 |
| Corrects | 0.45 |
| Contradicts | 0.50 |

## Mapping: StateBlock → the résumé's RAG

| StateBlock (C++ / Python port) | Résumé RAG |
|---|---|
| Node = a session page span / an evidence artifact | **A passage** (`VectorBackend` item `"<path>#<n>"`) |
| `pageId` | **The document** (its path). The page cap becomes "at most N documents in context". |
| `beginToken` / `endToken` | The passage's line range (`lines`) and its token count (chars ÷ 4) |
| `coordinate` (hidden / latent / lexical-hash) | **The passage's embedding.** It is stored at ingest as a 256-dim Matryoshka truncation of the Nemotron vector, re-normalised (decision D3). |
| Query coordinate | The query's embedding, with the `query: ` prefix and the same truncation |
| `projectKey` + `currentProjectKey` | The document's plot (`harness`, `quantlay`, `axis`, `resi`, `estate`, `profile`). The visitor's section comes from the proxy's "(The visitor is looking at …)" trailer. |
| `sourceKey` / `entityKey` / `lineageKey` | The document path / the named system / the document family (versions of one write-up) |
| `salience`, `authority`, `staleness`, `cost` | From the ingestion manifest:<br>• `salience`: the owner's weight<br>• `authority`: owner-approved public = 1.0, repo docs = 0.8, third-party = 0.5<br>• `staleness`: age from `as_of`, scaled over 365 days<br>• `cost`: 0 (token cost is its own term) |
| `duplicate` | Same content hash, or cosine above 0.97 to an earlier passage, both found at ingest |
| `correction` / `contradicted` + `corrects` / `contradicts` edges | `supersedes:` in the manifest. The new document `corrects` the old one, and the old one is marked stale.<br>Example: the pre-rewrite harness notes, superseded by the OOP rewrite. |
| Temporal adjacency edges | Neighbouring passages in the same document (radius 8). The time-jump cost becomes line-jump cost. |
| Semantic proximity edges | Top 16 cosine neighbours **within the candidate set** |
| `cites` / `supports` / `summarizes` / `expands` | Explicit manifest links, e.g. a case study `cites` a design doc, or the résumé PDF `summarizes` a case study |
| `authAllowed` | `public: true` in the manifest. Non-public files are never loaded into `resume-visitors`; the flag is a second check. |
| Admission by free bytes / KV blocks | **Dropped**: no GPU paging here. Replaced by a token budget (default 6,000) and the node/page caps (8 passages / 4 documents for Ask). |
| Plan / telemetry / graph digests, recurrent payloads, tensor pages | **Dropped** (the owner's 2026-10-03 rule: port the lightest version and keep the mechanism) |
| Attention modes | How a passage reaches the model:<br>• `dense_local`: the passage in full<br>• `sparse_anchor_expansion`: the passage plus the passages on either side<br>• `linear_selected_span_scan`: its lines only<br>• `summary_only`: the document's one-line summary from the manifest<br>• `contradiction_negative_basin_check`: included, labelled "superseded"<br>• `cold_no_load`: left out, but listed in the trace ("admitted vs left cold") |

## Decisions (recommended default first)

- **D1 Where the vectors live.**
  - **Recommended: the agent server's existing pgvector store**, tenant `resume-visitors`, mount `/library/resume/`. It is already deployed, already scoped by tenant, and already reached by Ask.
  - Alternative: a separate database in the résumé. Rejected: it duplicates the store, and Ask already runs on the agent server.
- **D2 Library or knowledge.**
  - **Recommended: `/library/resume/`** (read-only at run time, loaded offline by the owner).
  - `/knowledge/` is writable by the agent, which is wrong for a public visitor agent.
- **D3 Where the ranker gets coordinates.**
  - **Recommended:** store a 256-dim coordinate in each passage's value at ingest. Use the store's own embedder (verify the attribute in Phase 0), truncate, re-normalise, and round to 4 decimals (about 2 KB per passage).
  - Alternative A: read LangGraph's private `store_vectors` table, which couples us to its schema.
  - Alternative B: re-embed the about 64 candidates per query, which costs one batched embed call per search.
- **D4 Two stages.** pgvector finds the top 64 by cosine. Their document neighbours (radius 8) are added. Euler–Frenet reranks and selects within the budget. The bounds stay as in the port: at most 128 nodes, 1,024 edges and 4,096 dims.
- **D5 Port base.**
  - Start from the deleted Python port.
  - Add the C++ terms it lacks: same-project reward, time-jump and source-switch costs, summary reward, token-latency cost, the edge builder, page/node/token caps and modes.
  - Keep the C++ rule that the 0.45·q boost goes to the **current project**, not to corrections; corrections already earn +0.35.
- **D6 When retrieval runs.**
  - **Recommended:** retrieve **before the model, every turn**, with a small middleware on `resume-ask`. Keep `search_knowledge` for follow-ups.
  - Reason: on 2026-10-08 `resume-ask` made zero tool calls and never read its notes. A 90-word visitor answer shouldn't depend on the model choosing to search.
- **D7 How ingestion runs.**
  - **Recommended:** a workflow in live-resume that runs on `corpus/**` changes. It runs the loader in the harness platform image on the cluster runners, against `APS_DATABASE` and `HARNESS_EMBED_URL`.
  - Fallback: a one-off `kubectl` Job, with no image built by hand.

## Phases

### Phase 0: verify the ground (S)

1. **Embedding model from the agent server:**
   - `vllm-embed` answers `POST /v1/embeddings` from inside the agent-server pod. Use a light read only; never exec heavy Python there (2026-10-13 OOM).
   - The store has its vector table: `store_vectors` in `APS_DATABASE`, at 1,024 dims.
2. **Store embedder:** find how `PostgresStore` exposes its embedder (`store.embeddings` / `store.index_config`) in the deployed langgraph-checkpoint-postgres version. This settles D3.
3. **Baseline:**
   - Confirm `resume-ask`'s current version: `GET /agents/resume-ask`.
   - Ask it the ~20 questions from the eval draft (Phase 4) and record the answers. This is the "before".

**Exit:** facts written into this plan; the baseline saved.

### Phase 1: plain vector RAG live for Ask (M)

Harness PR:
- `profiles.json` (`resume`): `memory: ["project", "library"]`.
  - `AgentVersion.libraries()` falls back to the skill library names, so this mounts `/library/resume/` (read-only, searchable) in tenant `resume-visitors`.
  - It also brings `search_knowledge` with base `library-resume`.
- Retrieve-before-model middleware for `resume-ask` (D6): top passages into the turn's context, with sources.
- `skills/resume/resume-evidence-answer/SKILL.md`: answer from the retrieved passages, cite path:lines internally, keep the 90-word contract.
- `vectors.passages()`: cut any line longer than `PASSAGE_CHARS`.
  - Today a one-line file becomes one passage of any length. Measured: a 120,000-char line gives one 120,000-char passage.
- `library.load()`: accept a manifest (below) and store its metadata on each passage: `project`, `authority`, `as_of`, `salience`, `doc_id`, `summary`, links.

Résumé PR:
- `corpus/` with the documents and `corpus/manifest.yaml`, e.g.:

  ```yaml
  - path: resume/Leo-Coleman-Resume.md
    title: Résumé
    project: profile
    authority: 1.0
    as_of: 2026-10-01
    salience: 1.0
    summarizes: [case/harness.md, case/quantlay.md]
  - path: case/harness.md
    project: harness
    as_of: 2026-10-13
    supersedes: [notes/harness-v0.md]
    cites: [docs/harness-architecture.md]
  ```
- Ingestion workflow (D7).
- Fix the stale citations of the old `kernel/euler_frenet.py` in `docs/harness-showcase.md:27` and `specs/Case Study.dc.html:337`.

Order:
1. Merge the harness PR.
2. Rebuild the agent server. It follows harness merges only when agent-protocol's `server.yml` runs, so dispatch it.
3. Load the corpus.
4. Re-run the baseline questions.

**Exit:** `resume-ask` answers with sources from `/library/resume/`; cosine is the ranker.

### Phase 2: the Euler–Frenet module (M)

New `src/agent_harness/retrieval/trajectory.py` in the harness. It is pure Python with no store and no model.
- `Node`, `Edge` (kinds as in the C++ enum), `Config` (the C++ defaults: `eulerStep 0.25`, `eulerSteps 6`,
  `attractionQueryWeight 1.0`, `attractionProjectWeight 0.35`, `correctionBoost 0.45`, the repulsions, the mode floors
  0.78 / 0.55 / 0.25, `selectedNodeLimit`, `selectedPageLimit`, `selectedTokenLimit`).
- `build_edges(nodes, links)`: the builder's rules on passages (adjacency, top-16 semantic, same doc, manifest links).
- `rank(nodes, edges, query, project=None)`: the scoring above, returning each node's metrics.
- `select(ranked, caps)`: score order and the page cap; a node whose document didn't make the cap is dropped.
- `mode(node, ranked)`: the six modes.
- `replay(snapshot)`: reruns a captured selection (from the port's `replay_ranking`). It is for evals and debugging, not a digest chain.

Tests:
- Port `tests/test_euler_evidence.py` from git.
- Add golden cases from the C++ tests: `FrenetCurvatureSelectsAttentionMode` (`stateBlockContextGraphTest.cpp:186`), the budget/cap cases in `stateBlockTensorNativeSessionMemoryTest.cpp` (l. 2052–2118), and the "dropped by page cap" fix.

**Exit:** the module is green in CI and reproduces the C++ cases' orderings.

### Phase 3: wire it into the vector search (M)

- At ingest, `VectorBackend._index` stores each passage's `coord` (D3) and its manifest metadata.
- `VectorBackend.search(query, path, limit, *, rank="cosine" | "euler_frenet", project=None, budget=None)`.
  For `euler_frenet` it:
  1. asks the store for the top 64;
  2. adds the document neighbours;
  3. builds the edges;
  4. ranks and selects;
  5. returns passages with `mode` and `metrics`.

  Ask's retrieval searches the mount root, so the existing post-filter on sub-paths doesn't cut its candidates.
- `HarnessBackend.search` passes the new arguments through. `BackendRetriever` carries `mode` and `metrics` in each `Document.metadata`. `search_knowledge` takes an optional `project`.
- The D6 middleware renders each mode: full passage, passage ± neighbours, its lines, the summary line, or a "superseded" label. Cold passages are left out and listed in the trace.
- The ranker is chosen per agent (`metadata.retrieval: euler_frenet`); the default stays `cosine` until Phase 4 says otherwise.

**Exit:** `resume-ask` can run either ranker; traces show the admitted and the cold passages with their metrics.

### Phase 4: measure, then switch (S–M)

- **Eval set:** at least 40 visitor questions, each with its expected source documents and lines. Include ASK_CTX's chips, per-plot questions, "what changed" questions where superseded docs exist, and questions the corpus can't answer. Store it as a LangSmith dataset; the harness has `langsmith_upload_dataset`.
- **Experiments:** cosine vs Euler–Frenet on the same corpus and the same model.
- **Metrics:**
  - recall@k of expected sources;
  - context tokens used;
  - superseded passages admitted, which should be 0;
  - the grounding rubric (`GROUNDING_RUBRIC`) on the final answer;
  - "doesn't know" correctness on unanswerable questions.
- **Gate:** Euler–Frenet becomes `resume-ask`'s default only if it matches or beats cosine on recall at equal or fewer tokens and admits fewer superseded passages. Otherwise cosine stays, and Euler–Frenet stays behind the flag.

### Phase 5 (optional): show the evidence on the résumé

The case study already promises "the passages admitted into context, and the ones left cold". Once Phase 4 passes, Ask
or the harness stage can show each answer's admitted vs cold passages from the trace.

## Risks

- **The benefit is unproven.** The ranker was built for session pages, with hidden-state coordinates; the documents
  here use text embeddings. The weights are StateBlock's, untuned. Phase 4 is the safeguard.
- **"Frenet frame" is a name, not a frame.** The normal is a query-direction proxy (the port's own docstring). Say so in
  any public copy.
- **Store internals.** D3 depends on reaching the store's embedder (Phase 0). If it isn't reachable, use alternative B (re-embed the
  candidates) and accept one extra embed call per search.
- **Agent-server memory.** The ranker on 128 nodes × 256 dims × 6 steps is small. Keep it in pure Python or NumPy, and never run
  ingestion inside the server pod.

## PR map

| # | Repo | Content | Depends on |
|---|---|---|---|
| 1 | agent-harness | Phase 1 harness changes (profile scope, middleware, skill, passage cut, manifest-aware loader) | — |
| 2 | live-resume | Phase 1 corpus + manifest + ingestion workflow + doc fixes | #1 deployed |
| 3 | agent-harness | Phase 2 `retrieval/trajectory.py` + tests | — (parallel with #1) |
| 4 | agent-harness | Phase 3 wiring (`rank=`, coordinates at ingest, modes in the middleware) | #1, #3 |
| 5 | agent-harness | Phase 4 eval dataset + experiments; flip the default if the gate passes | #4 |
| (6) | quantlay-infra | Only if ingestion runs as a cluster Job (D7 fallback) | #2 |
