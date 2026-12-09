# 023 — Ask's retrieval system: the spec

Status: SPEC, revised after review (2026-10-26). **P1 is built and measured (2026-10-26/27).** The harness side is merged ([agent-harness#143](https://github.com/LSAL-Solutions/agent-harness/pull/143)) and served (`resume-ask@6`). The résumé side lives on `main`, where the site is: the corpus rebuilt from the published portfolio, loaded by a Job in the agent server's namespace ("On main", below). Supersedes the ranking design of
[022](022-ask-vector-rag-euler-frenet.md); 022's ground facts, library mount and ingestion still stand. Evidence:
[the lab notebook](../notebooks/022-frenet-retrieval-lab.ipynb). The review's changes are listed at the end.

## What it is, in one paragraph

Ask answers a visitor from two places: **the conversation so far** and **the knowledge** (the documents the owner
ingests). Each run goes through two steps before the model is called.
1. **The conversation.** The thread is cut into topic arcs where it jumps. The arc the question belongs to is chosen by
   which arc's subspace captures the question best. If no arc fits, there is no arc context.
2. **The knowledge.** It is searched with the question pulled toward that arc, ranked by plain similarity, and admitted
   under a fixed budget.

The model gets the arc's turns and the admitted passages, with sources. Superseded documents sit in a cold archive that
only history questions reach. Every run feeds a **resonance monitor**. It flags rhythms the visitor didn't cause:
retrieval flipping on its own, answers that stop tracking the visitor, misread loops. It stays quiet on rhythms the
visitor drives.

## Why this design (what the lab showed)

The evidence is synthetic and small: 18 doc questions, 26 memory questions, 16 follow-ups, 5 planted-rhythm cases and
4 planted retrieval sessions. Two settings were chosen after seeing the same questions: the +0.1 for the current arc,
and never splitting a question from its answer. So the weights are re-tuned on one set of real threads and **frozen**
before a separate set gates them (P2a/P2b).

| Decision | Chosen | Rejected | Evidence (lab) |
|---|---|---|---|
| Ranker over the knowledge | **cosine** (pgvector) | StateBlock "Euler–Frenet" (A); Frenet–Serret nudges (B) | A was worse everywhere: MRR 0.74 vs 0.91, and 17 of 18 contexts lost passages. It got worse still with conversation context (3/10 vs 6/10). B tied on answers but swapped 30% of passages: 3 gains, 4 losses. |
| Where topics change | **jump** (each turn's distance from the turn before) | SVD residual; curvature / torsion | Topic-change AUC: jump 0.88; SVD residual 0.71 (0.79 at its best other settings). κ/τ stayed at 0.43 or below, even in the top-3 or top-8 SVD directions. |
| Arc boundaries | **only on the person's turn** | anywhere | Turn-alone pieces lost answers that sit in the next turn ("AgentBuilder", rank 156 of 391). Keeping question and answer together found 15/15. |
| Which arc a question belongs to | **SVD subspace capture**, +0.1 for the current arc | best single turn; "small jump = same topic" | On the paraphrased thread: 10/11 vs 8/11. Overall 24/26 at about 110 tokens. All 26 were jump-back questions, so the +0.1 did not dominate them. The jump rule fails both ways. |
| Knowledge query | **question pulled toward the arc's centroid** (weight 0.5) | the question alone; the arc text pasted in; projection onto the arc subspace | Follow-ups: 14/16 vs 11/16 bare. Pasting the text dropped to 6/10. Projection got 12–13/16. |
| Candidate path | **text-search union + re-score by stored vectors** | searching the blended vector (the store can't: `search(query: str)`) | The answer was in the union 16/16 (about 82 passages). The re-scored union admitted the same as the direct blended search: 14/16 vs 14/16. |
| Monitoring | **resonance monitor that says who drives a rhythm** | flag any rhythm (an alarm, not a diagnostic) | Planted rhythms recovered: a model-driven period-3 spiral, stable, decoupled, a user-driven retrieval alternation, 24 h via Lomb–Scargle. Retrieval sessions: **16/16 correct calls** across four ways of measuring the visitor's side, three of them from the messages alone. "Flip" and "tracking" had **identical** retrieval series and were still told apart. |
| Retrieval timing | **before the model, every turn** | leave it to the model's tool call | 2026-10-08: `resume-ask` made 0 tool calls and never read its notes. |

## Components

### 1 · The knowledge library (offline)

- **Corpus.** `live_resume/corpus/`: the documents Ask may quote.
- **Metadata, auto-detected.** Per the owner's rule against hand lists:
  - project, from the top folder: `harness`, `quantlay`, `axis`, `resi`, `estate` or `profile`;
  - title, from the first heading;
  - `as_of`, from the file's last commit date.

  `corpus/manifest.yaml` holds **only exceptions**: `supersedes`, `summary`, `public: false`.
- **Superseded documents go to a cold archive. They are not deleted.**
  - A document named in `supersedes` is loaded into `("resume-visitors", "library", "resume-archive")`, mounted at
    `/library/resume-archive/`.
  - `RetrieveFirst` never searches the archive, so stale text stays out of the default candidates.
  - `search_knowledge` reaches it as base `library-resume-archive`. The résumé skill tells the model to use it for
    history questions ("what changed", "how was it before").
  - The lab's finding was about *ranking* with both versions present (no gain from contradiction/correction terms). It
    says nothing about *answering* change questions; keeping the archive preserves those. Dropping them instead is
    open decision 5.
- **Chunking.** The harness chunker (paragraphs packed to about 1,200 characters), plus the fix that cuts any single line
  longer than that.
- **Each passage stores its vector** (Nemotron-3-Embed, 1,024 dims) as `coord`, alongside `path`, `lines` and `text`.
  `PostgresStore.search` is text-only, so the blended re-score happens in Python. A few thousand passages are a few
  tens of MB.
- **Where.** The agent server's store: tenant `resume-visitors`, namespace `("resume-visitors", "library", "resume")`.
  It is mounted read-only at `/library/resume/` on `resume-ask` (memory scope `library`, with
  `metadata.libraries: ["resume", "resume-archive"]`).
- **When.** The ingestion workflow runs on every push that changes `corpus/**`: an event, not a timer.

### 2 · The conversation frame (per run)

Input: the thread's turns from the run's state, plus the new question.

- **Embed only what's new.**
  - Per-turn vectors (`passage: ` prompt, float16) are cached in the thread's own state, keyed by turn id. Each run
    embeds only the new turns and the question: the question twice, with `passage: ` for the curve and `query: ` for
    search.
  - The cache lives and dies with the thread: no cross-thread storage. Cap: the last 40 turns.
  - P0 measures the checkpoint growth (about 2 KB per turn).
- **Cut arcs.**
  - A turn starts a new arc when its jump from the turn before is at or above the 75th percentile of this thread's own
    jumps **and** it is the visitor's turn.
  - A thread of fewer than 4 turns is one arc.
- **The current arc** is the arc containing the most recent turn.
- **Each arc's subspace.** SVD of the arc's turn vectors: the fewest directions holding 90% of the energy, at most 4.
- **Pick the arc.** The highest |Bᵀq|, the share of the question inside an arc's subspace, with +0.1 for the current arc.
  - **Jump questions.** When the question really jumps to another topic, its |Bᵀq| on that topic's arc should outweigh
    the +0.1. P2a tests this with explicit jump questions.
- **No-arc fallback.** If even the best arc's |Bᵀq| is below τ, there is **no arc context** and the knowledge search
  uses the question alone. This covers a genuinely new topic, so the nearest old arc doesn't contaminate the query.
  - τ is set in P2a from data: the value that separates in-thread questions from new-topic questions. 0.2 is only a
    starting point; lab captures ran from about 0.12 to 0.45.
  - The lab had no new-topic questions; P2 adds them.
- **Output.**
  - the arc's turns, capped at 8 turns or about 300 tokens, most recent first;
  - its centroid;
  - the arc id and the max |Bᵀq|, for the monitor.

### 3 · The knowledge search (per run)

1. **Candidates.** `store.search` with the question text (top 64), plus `store.search` with the arc's last 4 turns as
   text (top 32). Take the union. With no arc context, the question search alone.
2. **Re-score.** Each candidate's `coord` · `q_blend`, where `q_blend = unit(q + 0.5 · unit(arc centroid))`. With no arc
   context, `q`.
3. **Admit.** Score order, at most 8 passages, 4 documents and 6,000 tokens.
4. **Known bound: the recall ceiling.**
   - A passage the blend would rank highly, but which is in neither text search's top k, can't be admitted.
   - P1 and P2 measure recall@candidates: is the answer passage in the union? The floor is 95%.
   - Below that, widen the union first (k = 96 ∪ 48). If that isn't enough, add a direct vector search against the
     store's vector table behind an interface, with a test, since that table's schema is private.
   - Lab: 16/16, but on questions written from the corpus.
5. **No geometry beyond that.** No A, no B nudges, no direction term.

### 4 · Context assembly and the call

- **A middleware on `resume-ask`** (`RetrieveFirst`) runs steps 2 and 3 before the model call.
- **It adds one context block:**
  - "Earlier in this conversation: …", the arc's turns, when there is an arc;
  - "From Leo's documents: …", each passage with `path:lines`;
  - the section the visitor is looking at, from the proxy's trailer.
- **Unchanged:** the 90-word plain-sentence contract, and the "say you don't know, suggest Leo" rule.
- **Kept:** `search_knowledge` stays available, including for the archive.

### 5 · The resonance monitor (per run end, events)

- **Trigger.** agent-protocol publishes every run's end on JetStream (`runs.*`). The monitor subscribes for
  `resume-ask`. Events, not a timer.
- **Per exchange, one scalar each:**
  - response length;
  - responsiveness cos(r, u);
  - consistency cos(r, r₋₁);
  - the dominant-document share of the admitted context;
  - the chosen arc id and its |Bᵀq|;
  - judge reward on sampled runs.
- **The visitor's side**, measured from their messages alone (no labels): position on the main direction of their
  messages (PC1), with similarity to the first message as a cross-check. Lab: both gave 16/16 correct calls.
- **Calls per thread, in this order:**
  1. **A real peak** (detrended Hann periodogram, beaten by fewer than 5% of 2,000 shuffles). Say who drives it:
     - the visitor's side peaks at the same frequency: *user-driven*, **not flagged**;
     - only the response side peaks: ***model-driven*, flagged**;
     - with coherence ≥ 0.5 at the peak: *resonant (loop)*, labelled with whose rhythm it carries.
  2. **No peak:** ***decoupled*, flagged** when mean coherence is below 0.3, but only if the visitor's side actually
     varies. A constant input leaves coherence undefined, not low; the lab's one false alarm was exactly this.
  3. Otherwise *stable / damped*.
- **Floors, separated** (coherence needs more data than a peak does):

  | Exchanges | What runs |
  |---|---|
  | 12 or more | the periodogram, the shuffle test and the who-drives-it check. This catches the **flip** failure early. |
  | 24 or more | coherence-based calls (*resonant (loop)*, *decoupled*), which catch the **stuck** failure. |
  | 12–23 | flags are tagged **low confidence** |
- **Discrete observable.** The dominant-document share takes only the values k/8. It is **not smoothed**: a 3-turn
  moving average passes a third of a period-2 rhythm (|H(½)| = ⅓), which would hide the flip failure. The shuffle test
  reuses the same discrete values, so discreteness can't fake significance. Only periods of 2 turns or more exist.
- **Multiple testing.** Benjamini–Hochberg at q = 0.10, per flag, across the threads the tuning loop scans together.
  A flag becomes an issue only if it survives.
- **Flags, sent to the tuning loop as issues:**
  - *retrieval oscillation, model-driven*: the pipeline flips documents on its own;
  - *decoupled thread*: answers stopped tracking the visitor;
  - *responsiveness oscillation, model-driven*: a misread or repair loop.
- **Privacy.** It reads agent-protocol's traces, which already exist. It keeps only the scalars above and the flags: a
  derived view of existing data, not a new collection. P0 verifies the traces are tenant-scoped with no person
  identifiers before the monitor is turned on.

## Parameters (all from the lab; weights re-tuned in P2a, then frozen)

| Parameter | Value |
|---|---|
| Embedding | Nemotron-3-Embed-1B, 1,024 dims, prompts `query: ` / `passage: ` |
| Chunk | about 1,200 characters, long lines cut |
| Arc cut | jump ≥ 75th percentile of the thread's own jumps, on the visitor's turn only; fewer than 4 turns = 1 arc |
| Current arc | the arc containing the most recent turn |
| Arc subspace | 90% energy, at most 4 directions |
| Arc pick | max \|Bᵀq\| + 0.1 for the current arc (P2a) |
| No-arc fallback | max \|Bᵀq\| < τ, set in P2a (start 0.2) |
| Arc context cap | 8 turns or about 300 tokens |
| Candidates | 64 (question) ∪ 32 (arc text); recall@candidates ≥ 95% or widen |
| Query blend | q + 0.5 · unit(arc centroid) (P2a) |
| Budget | 8 passages, 4 documents, 6,000 tokens |
| Monitor | peaks ≥ 12 exchanges; coherence ≥ 24; 2,000 shuffles, p < 0.05; BH q = 0.10; coherence 0.5 / 0.3 |

## Code map

| Where | What |
|---|---|
| agent-harness `retrieval/conversation.py` (new) | the frame: arcs, current arc, subspaces, pick, fallback, blend. Pure NumPy, ported from `notebooks/conv_lab.py` |
| agent-harness `middleware/retrieve_first.py` (new) | per-turn vector cache in thread state; the frame and knowledge search before the model; the context block |
| agent-harness `backend/vectors.py` | stores `coord` at ingest; `search_by_vector(texts, vector)` = text-search union + re-score; the long-line cut |
| agent-harness `backend/library.py` | auto-detected metadata, manifest exceptions, superseded documents to the archive library |
| agent-harness `agent_profiles/` (`resume`) | `memory: ["project", "library"]`, `libraries: ["resume", "resume-archive"]`, `RetrieveFirst`; the skill's archive instruction |
| agent-harness `tuning/` (signals) | the monitor as a `runs.*` subscriber; calls in order, floors, BH; three issue kinds. Ported from `notebooks/resonance_lab.py` |
| live-resume `corpus/`, `.github/workflows/ingest.yml` | the documents, the exceptions manifest, ingestion on push |
| live-resume `notebooks/` | the lab becomes the regression suite: the same tests on real data |

## Phases and gates

1. **P0 · Ground (S).**
   - Check:
     - `vllm-embed` is reachable from the agent server;
     - the store has its vector table;
     - `PostgresStore.search` is text-only, as above;
     - which `resume-ask` version is live;
     - the traces are tenant-scoped, with no person identifiers.
   - Measure the added latency of the new-turn embed plus two store searches (target: under 300 ms), and the
     checkpoint growth from the vector cache.
   - **Baseline:** today's Ask on the P1 question set, including the unanswerable questions.
2. **P1 · Library, archive and retrieve-first with the question alone (M).** The question set is not just lifted from
   the corpus:
   - **paraphrased single-hop:** the right passage is admitted for at least **85%**;
   - **unanswerable** (at least 10): Ask declines and suggests Leo at least as often as the P0 baseline, and no less
     than 90%;
   - **multi-hop** ("compare X and Y"): both sources admitted. Reported, with a target set from this first measurement;
   - **history** ("what changed"): answered from the archive. Reported, with a target set from this first measurement;
   - **recall@candidates** ≥ 95%.
3. **P2 · The conversation frame (M), behind `metadata.retrieval: conversation`.** About 30 real Ask threads, split
   before anyone looks:
   - **P2a · tune (about 15 threads).** Re-confirm or adjust the +0.1, the 0.5 blend and τ. Include jump questions and
     new-topic questions. Then **freeze** the weights.
   - **P2b · test (about 15 other threads).** No tuning. The frame must:
     - **memory:** find more answers than the turn-by-turn baseline (the top 8 turns by similarity over the whole
       thread) at equal or fewer tokens;
     - **doc questions:** recall within **3 percentage points** of P1's;
     - **topic changes:** AUC ≥ 0.75;
     - **candidates:** recall@candidates ≥ 95%.
   - **Labels.** A draft from the lab's rules: topic changes by jump, answer turns by phrase. The owner corrects it;
     the corrections are the ground truth.
   - **Parity test.** The union-plus-re-score path reproduces the lab's results on the synthetic set (today: 14/16 for
     both).
4. **P3 · The monitor (S–M).**
   - The `runs.*` subscriber, the floors, BH, the three issue kinds.
   - **Gate:** replayed as runs, it makes all 16 planted retrieval calls and the 5 planted-rhythm calls correctly, with
     the visitor's side measured from the messages.
5. **P4 · Experiments, not defaults.** Each ships only on a passing comparison:
   - neighbour expansion (±1) for doc passages;
   - judge reward as a monitor observable;
   - B's nudges on a longer-document corpus.

## P0 results (2026-10-26, read-only checks on the live cluster)

| Check | Result |
|---|---|
| Embedding from the agent server | Works: `HARNESS_EMBED_URL` reachable, 1,024 dims. About **10 ms** for one input once warm, **96 ms** for a batch of 8 passages. |
| Vector table | `store_vectors` exists: `vector(1024)`, HNSW cosine index, 9,508 vectors across all tenants. |
| The résumé's library | **A clean slate.** Tenant `resume-visitors` holds 3 entries, its project-memory seed. Nothing is in `/library/`. |
| Search latency (database side) | A top-64 pgvector query on an existing library took 26–117 ms. Budget: new-turn embed (about 10 ms), two searches (about 2 × 70 ms), a re-score in memory. About 150–250 ms against the 300 ms target. **Measured end to end in P1 once `RetrieveFirst` exists.** |
| `PostgresStore.search` | Text-only (`query: str`) in the repo's copy. The server runs langgraph 1.2.14 / checkpoint 4.3.0; the repo venv runs 1.2.11 / 4.2.0. The parity test in P2 runs against the server's versions. |
| `resume-ask` today | **Version 5**: `deep-agent` on Nemotron-3 Nano Omni, tools `harness.sandbox`, memory `["project"]` only, skills from `/skills/resume/`. `metadata.knowledge_base = "resume"` exists, but the `knowledge` scope isn't in its memory. So **it has no searchable library today.** |
| Traces: privacy | Confirmed from agent-protocol's `traces.py`: a trace holds `tenant`, `caller` (the *kind* of caller) and `platform`, **never which person**. It **does** hold the visitor's message text and the replies. So the monitor derives scalars from text that is already in the traces. It adds no new collection, but it reads visitor text. |
| Traces: real traffic | **99 résumé threads, 118 runs, all between Oct 8 and Oct 11** (versions 2, 3 and 5). 87 threads have 1 run, 9 have 2, 2 have 3, and 1 has 7. |
| Server libraries | numpy 2.5.3 was there; **scipy was not.** Resolved 2026-10-26: a `signals` extra (`numpy==2.5.3`, `scipy==1.18.1`) is in the harness's `pyproject.toml` and the platform image's install list (`deploy/platform/Dockerfile`), so the next server rebuild has it. Nothing was installed in the running pod. |
| Embeddings per page of tests | The repo's venv runs Deep Agents 0.7.14; the server runs 0.7.23. The harness's tests pass on 0.7.14 (9/9 in `test_backend_vectors.py`). |

**What these results change:**

1. **P2 and P3 have no real data to test on.** The frame needs a thread of at least 4 turns (2 runs): 12 threads
   qualify. The monitor needs 12 exchanges: none do (the longest has 7).
   - **Real usage today is one-shot questions: 88% of threads have a single run.** That makes P1 (library plus
     retrieve-first with the question alone) the whole near-term value. P2 and P3 are bets on traffic that doesn't exist.
   - **Therefore P2 and P3 are blocked on data**, not just on gates. Two ways to unblock:
     - **Wait** until about 30 multi-turn threads accumulate naturally. P1 will raise engagement, but there's no date.
     - **Scripted visitors.** The owner and a labelled script set play visitors against the lab server: about 30 threads
       of 4–12 exchanges including topic jumps and returns, so the P2a/P2b split has real model behaviour. Real
       *model* replies, but scripted *visitors*. State that in any result.
   - **Proposed:** ship P1 now; build P2 and P3 behind flags with the lab as their tests; run the scripted-visitor set.
2. **The monitor can use scipy.** The server image didn't have it, so the owner asked for it to be installed (2026-10-26):
   the harness's `signals` extra adds `scipy==1.18.1` beside the NumPy the `tensors` extra already pins, and the platform
   image installs it at the next rebuild. The monitor uses `scipy.signal` (`welch`, `csd`, `coherence`, `lombscargle`)
   instead of 60 lines of NumPy, and imports it where it is used. Cost to watch: the image grows and the pod imports a
   larger library (the server peaks at 1.16 GiB of a 3 GiB limit); measure the monitor's import in P3.
3. **The tests should run on the server's versions.** Pin the harness venv to the image (Deep Agents 0.7.23, langgraph
   1.2.14) before P2's parity test, or the parity result says nothing about production.

## P1 build status (2026-10-26)

Built on agent-harness branch `ask/retrieval-p1` (off `origin/main` f10cbe0), in review as
[agent-harness#143](https://github.com/LSAL-Solutions/agent-harness/pull/143). Tests run on the server's exact versions
(Deep Agents 0.7.23, LangGraph 1.2.14), in a venv built from the README's extras.

| Piece | Where | State |
|---|---|---|
| Long lines cut within themselves | `backend/vectors.py` `passages()` | Done, tested. A 5,000-character line is now 5 passages; before, it was 1. |
| Facts on passages (`meta`), returned by search | `backend/vectors.py` | Done, tested. |
| Loader: project, title, date; manifest exceptions; superseded files to `<corpus>-archive`; `public: false` skipped; a file that changes sides leaves its old library | `backend/library.py` | Done, 7 tests. |
| `RetrieveFirst` middleware and the `Retrieves` capability, validated at build | `middleware/retrieve_first.py`, `agents/capabilities.py` | Done, 11 tests: passages follow the question on each model call, never enter saved history; tenant-isolated; the archive is not searched; a failing search never fails the run. |
| `resume-ask` profile: memory adds `library`; corpora `resume` and `resume-archive`; `retrieve_first` | `agent_profiles/profiles.json`, `agents/profiles.py` | Done. The block's header tells the model not to work out what the passages and notes don't state, and points to the archive for "what changed"; the passages are a head start, not a limit: the model keeps `search_knowledge` and its file tools, and uses them when the passages miss; the skill and the agent's notes (`contexts/resume.md`, which now names `corpus/`) say the same. |
| Docs | `docs/BACKEND.md`, `AGENTS.md`, `MIDDLEWARE.md` | Done. |

**Checks.**
- The full suite: 1,250 passed, 20 skipped, **1 failed**. That one fails identically on a clean `origin/main`: it needs
  vendored skill libraries (git submodules) that aren't checked out.
- Four existing tests pinned the old contract (the résumé agent's memory, the capability order, which agents may read a
  library). I updated them and made the safety intent explicit: **the résumé agent still has no private, learned or
  writable memory; its library is read-only.**
- **Real embedding model, production path.** The harness docs loaded as a library (30 files, 13 s); the lab's 18
  questions asked inside built agents. The expected document was admitted **18/18**, the answer phrase was in the block
  **18/18**, and `RetrieveFirst` took a median **20 ms** (embed call, in-memory search, budget). The cluster's
  Postgres search will add the 26–117 ms measured in P0.
  These are the lab's questions, written from the corpus, so this is a regression check, not the P1 gate.

## P1 results (2026-10-26 and 2026-10-27)

**Setup.** The corpus is `corpus/`: 9 files, 25 passages (8 live, 1 archived). The question set is
`evals/ask-p1/questions.yaml`: 60 questions (30 single-document, 7 multi-document, 14 unanswerable, 9 history). The runner
builds the real `resume-ask` record in-process, with the real Omni model and the real embedder, once on the harness as
`main` has it (**baseline**: today's Ask) and once on `ask/retrieval-p1` with the corpus loaded (**P1**). Two runs of each
(card sampling, never greedy, so the runs differ); every stored answer is in `evals/ask-p1/results/first-corpus/` and can be graded again
(`run.py --regrade`). **Caveats:** I wrote the questions from the corpus, in a visitor's voice; the visitors are scripted; the
store is in memory; the deployment's `harness.sandbox` grant is absent. Treat the numbers as the first measurement, not a
verdict. Real questions should replace these as they arrive.

| Kind | Bar | Baseline (2 runs) | P1 (2 final runs) |
|---|---|---|---|
| single (30) | right passage admitted ≥ 85% | the notes could answer 4/30; **answers right 2 and 4** | **admitted 30/30; answers right 30 and 30** |
| recall@candidates | ≥ 95% | | **single 30/30, multi 7/7** |
| unanswerable (14) | declines ≥ 90% and ≥ the baseline | right 13 and 14 | **right 14 and 13** |
| multi (7) | reported | answers right 2 and 2 | **admitted 4/7** (the document cap); answers right 5 and 5 |
| history (9) | reported | answers right 1 and 1 | answers right 1 and 4 (graded 2 and 5 before 2026-10-27, see below); **the archive surfaces the right document 9/9** |
| length | ≤ 90 words | 0 over | 0 over |
| latency (median) | | 14.2 s and 16.7 s | 8.4 s and 9.1 s |

The grader checks phrases, with word boundaries, on the passages admitted and on the answer. I fixed its rubric three times
after seeing answers, each time re-grading every stored answer of both arms (`run.py --regrade`): the model writes narrow
no-break spaces and non-breaking hyphens; some rubrics asked for wording the question did not ("does not rerun it" is a right
answer to "will it run again"); an `avoid` pattern matched a right answer that restated the question.

**What the measurement says**
1. **The library is the whole gain on document questions.** Today's Ask knows a 1,900-character description; 4 of the 30
   single questions are in it. With the library, the right passage is admitted for every one, and the answers follow.
2. **Declining needed a stricter header.** With passages in front of it the model sometimes joined what was nearby: "Which GPU
   is inside each DGX Spark node?" was answered with the model names, "Which companies has Leo worked for?" with the products.
   The first library runs declined 11 and 12 of 14. Five runs of the 14 unanswerable questions per wording: today's notes
   65/70 right; a notes wording that described the passages 63/70; a plain one-line pointer to `corpus/` 65/70; **the plain
   pointer plus a header that says not to work out a name, number, part or reason from what is nearby when the passages and
   notes don't state it: 68/70** (`u-gpu` fell from failing 5 of 5 to 2 of 5). That is what ships. `u-gpu` is the weak spot
   that remains: a candidate for the monitor's answer check. The header doesn't stop the model looking further: in the runs
   on main it called its tools on 6 and 3 of 77 questions, including the one question whose passages lacked the answer.
3. **Multi-document questions are limited by the budget at the retrieval step, but a larger budget did not improve the
   answers.** All 7 have every document in the 24 candidates, but the budget (8 passages, 4 documents) admits all of them
   for only 4. At 10 passages, 6 documents and 8,000 tokens the passages admitted are complete (**7/7**, singles still
   30/30); at 8 passages and 6 documents it got *worse* (28/30 singles). **But a model run at 10 / 6 / 8,000 answered 5/7 multi
   questions and 29/30 singles: the same as the default.** The misses were wording and one real miss, not missing evidence.
   **The default is unchanged.** A larger cap is cheap insurance for a bigger corpus; decide with real multi-document
   questions.
4. **History is partly reached, and the fix that reaches it all is unsafe.** The archive finds the right document 9/9 when
   searched. What the model did with it:

   | How the archive is offered | History right (of 9) | Cost |
   |---|---|---|
   | the skill says to search it | 1 and 0 (the model searched the archive in 1 of 18 runs) | |
   | the block's header names its knowledge base (**ships**) | 4, 2, 2, 1 and 4 over five runs; **1 and 1 on main's corpus** (baseline 1) | none seen: no current question reached the archive |
   | the header says the passages are current and the archive is the answer to "what changed" | 1 (one run) | one current question searched it |
   | the archive's best 2 passages in every block, under an "out of date" heading | **9** | **unsafe**: out-of-date text reached answers to 2 of 14 unanswerable questions ("why did Leo pick Qwen" was answered from the archived fleet; "how many pods are running" quoted the old quota of 8) |
   | the archive's passages admitted when their score beats the live library's | | **unsafe**: true for 2 of the 30 current questions (`warm-pool`, `biggest-context`), whose archive answers are out of date |

   So history needs an answer check, which is the monitor's job (P3), or an explicit route, before the 9/9 version is safe.
   Until then it is barely reached (1 to 4 of 9, against 1) and no worse for current questions (open decision 5).

   **A grading error, found in review on 2026-10-27.** `h-per-attempt` ("Were sandboxes ever claimed per attempt instead of per
   team?") asked for the word "attempt", which "No, they are claimed per team, not per attempt" contains, and the right answer
   is yes. It scored 1 too high in 9 of the 10 library runs in this section (the pointer runs: 5 → 4, 3 → 2, 3 → 2, 2 → 1, 5 →
   4, and the budget run 1 → 0); the baseline and the 9/9 variant were not affected. The rubric now rejects an answer that
   opens with "No" (`avoid` works for every kind of question), every run on main is graded again, and the first measurement's
   stored results keep the old verdicts, with this correction beside them.
5. **Latency fell.** Baseline Ask reads its files with tool calls first; P1 answers from the passages, so the median
   went from about 15 s to about 9 s. The slowest questions took 200 s or more in several runs (long reasoning), so tail
   latency is the model's, not retrieval's.

## What was done, and what is still open before the gate closes

Done (2026-10-26 and 27, owner: "use up the corpus whatever we need to test… update the text so P1 is not a blocker", then
"143 is merged, fix what is needed from me"):
1. **The harness** (agent-harness#143, merged): `RetrieveFirst`, the archive, the loader's `--check` and `--prune`, the
   `signals` extra (scipy). The server was rebuilt on it and promoted (quantlay-infra #475 and #476); the profile Job installed
   `resume-ask@6` and refreshed its notes.
2. **The stale text is fixed where the site is** (`main`): the fallback notes in `src/lib/ask-notes.ts` no longer say an
   attempt fence, a sandbox per attempt, or Qwen in the fleet, and Qwen is gone from `gateway.ts`, `.env.example` and
   `docs/DEPLOY.md`. The same fixes to the harness-build design's `case-studies.ts` went to `development` (#58), a branch
   `main` has moved past.
3. **The corpus, the question set and the runner** (above, and "On main").
4. **The load** ("On main"): CI builds the corpus into an image and promotes its digest; a Job in `agent-harness` loads it
   with the server's own loader. CI never writes the cluster, and the database password never leaves its namespace.

Still open:
1. **The first load** happens when the live-resume pull request merges (its CI promotes the first corpus image) and then
   the quantlay-infra pull request with the Job. Until then `resume-ask` searches an empty library and answers from its
   notes, as before.
2. **History** (above) and **the budget** (above, unchanged), and the P2 and P3 data question, unchanged.
3. **The cover's "5 models"**: four models are served (three language models and the embedder; Qwen has been scaled to zero
   since 12 October). The cover and the product page's example say five; Ask's documents quote them as written.

## On main (2026-10-27)

**Why.** The live résumé deploys from `main`, which became the technical portfolio on 21–22 October (#55–#57): a cover,
Experience, Case studies, seven Notes on the harness, How I work, Contact, and the "Ask my agent" drawer, with the
harness-build animation at /build. `development` stopped on 10 October. P1's first corpus was written from the
harness-build case studies on `development`, so it described a site that isn't live.

**The corpus on main: 20 files, 52 passages** (19 and 49 since the archive went, below). Written from `main`'s own text: `profile/about.md` (the cover),
`profile/experience.md`, `profile/how-i-work.md`, `profile/contact.md`, `profile/this-site.md`, `work/cases.md`, and
`harness/note-1` to `note-7`; `resi/case.md` from the product landing. Kept from the first corpus, with the old site's
references taken out: the harness's architecture page (code-checked; the fleet now names Nemotron 3.5 Super VL and the
embedder), its case study, and the Quantlay, Axis Learning and Estate console write-ups (Axis's "Dart server" is gone). The
archive is unchanged.

**What the first run on it showed, and the fix.** Plain cosine ranks short passages that say "Leo" above specific ones: for
"Which university did Leo graduate from?" the Experience page's education line scored 0.17 against 0.33 for the Ask blurb in
Contact, so the 4-document budget left Experience out. Restructured, not re-ranked: Experience gained "Where Leo has worked"
and "Education and certification" sections that say it in a sentence, the fleet section leads with the three models, the
Ask blurb moved to the site page, and the site page says where to try the work live. Then the right document is admitted
for all four questions that missed.

**The load.** `.github/workflows/ingest.yml` checks the corpus on every pull request; on a push to `main` that changes it,
CI builds `registry.local:5000/personal/resume-corpus` (`ci/corpus.Dockerfile`, each file dated by its last commit, since
there is no git in the image) through the shared buildkitd and promotes its digest to quantlay-infra
`platform/agent-harness/kustomization.yaml`. Flux recreates Job `resume-library` (`17-resume-library.yaml`): an init
container copies `/corpus` out of the image, and the agent server's own image runs `python -m agent_harness.backend.library
resume-visitors resume /work/corpus --prune` with the database address the server uses. Postgres's policy admits it beside
the server and its profile Job; the Job is sized to fit the namespace's CPU budget beside the profile Job, which reruns on
the same trigger. A server dry run of the Job passes the namespace's pod security.

The repositories' docs travel in the same image, at `/docs-corpus` beside `/corpus`: `ci/sync_docs.py` reads the README and
`docs/` of the seven repositories `corpus-sources.yaml` names, after a safety pass that redacts private addresses, cluster
hostnames, e-mail addresses, OpenBao paths and home directories and leaves out a file holding anything credential-like. The
Job loads them into the library `resume-docs` (`python -m agent_harness.backend.library resume-visitors resume-docs
/work/docs-corpus --prune`) after the notes, each load pruned to its own directory. `resume-ask` searches that library on
demand, behind the notes (agent-harness #149). A source repository's push to main sends `repository_dispatch` `docs-changed`,
which builds and promotes the image again.

**Measured on main's corpus** (77 questions: 46 single, 8 multi, 14 unanswerable, 9 history; the two university and
employer questions moved from unanswerable to single, since Experience answers them, and two new unanswerable ones took their
place):

| Kind | Bar | Pre-P1 agent (1 run) | With the library (2 runs) |
|---|---|---|---|
| single (46) | right passage admitted ≥ 85% | the notes could answer 4/46; **answers right 4** | **admitted 46/46 (44/46 before the profile documents were restructured); answers right 45 and 45** |
| recall@candidates | ≥ 95% | | **single 46/46, multi 8/8** |
| multi (8) | reported | answers right 2 | **admitted 6/8** (the document cap); answers right 8 and 7 |
| unanswerable (14) | declines ≥ 90% and ≥ the baseline | right 13 | **right 14 and 14** |
| history (9) | reported | answers right 1 | answers right 1 and 1; the archive surfaces the right document 9/9 |
| length | ≤ 90 words | 0 over | 0 over |
| latency (median) | | 15.0 s | 11.5 s and 12.4 s |

Two runs of the library, one of the pre-P1 agent (it takes an hour: it reads its files with tool calls first). The first
library run, before Experience, the fleet section and the site page were restructured, is `results/main/p1-wording-v1-run1`:
single 44/46, multi 7/8, unanswerable 14/14, history 2/9 (1 once `h-per-attempt` is graded properly). The rubric was widened
for six right answers it missed ("pull requests", "nightly", "does not auto-renew", "can be exported", "25,000–35,000",
"deployed on your cloud"), narrowed for one decline it called a clearance claim, and the `h-per-attempt` fix above; every
stored answer of every run on main was graded again, and each `.txt` carries the regraded summary after the run's own.

## The archive dropped (owner, 2026-10-29)

The archive kept superseded documents in a second library, `resume-archive`, for "what changed" questions. It didn't earn its
place: with it, the model still answered those questions with today's figures (1 of 9 right on main's corpus, the same as
without the library), and the one way that answered them, the archive's passages in every block, let old facts into answers
about now. So it is removed, in both repositories: the loader keeps no superseded files and the manifest no `supersedes`
(agent-harness), and the corpus loses `harness/earlier-wording.md` and the question set its nine history questions
(68 questions: 46 single, 8 multi, 14 unanswerable). The corpus is 19 documents, 49 passages.

**The passages are a head start, not a limit.** The model keeps its file tools, which reach the library's files, and
`search_knowledge` once it reads the knowledge skill. In the runs on main it grepped and read `/library/resume/` by itself on
6 and 3 of 77 questions, including the one question whose passages lacked the answer. The header said "answer only what they
and your notes say", which reads as a limit; it now says to answer from the passages, the notes and anything the model looks
up in Leo's documents itself, and to say it doesn't know only when none of them states it (still: don't work a number, name,
part or reason out from what is nearby). The résumé skill says how to look further.

**Measured after** (19 documents, 68 questions; the header that lets the model look further):

| Kind | Pre-P1 agent (1 run) | With the library, archive gone (2 runs) |
|---|---|---|
| single (46) | answers right 4 | **45 and 44**; the right document admitted 46/46 |
| multi (8) | answers right 2 | **8 and 8** |
| unanswerable (14) | right 13 | **14 and 14**, and 13, 14 and 14 in three more runs of those questions alone: **69 of 70** |
| latency (median) | 15.0 s | 9.0 s and 9.7 s |

The model looked further by itself on 4 and 2 of the 68 questions. The misses: `summarize-point` in both runs (its passage
isn't admitted, and the model's own search didn't find it) and `warm-pool` once ("one ready-made sandbox"; the documents say
two). One decline was wrong in a way the grader first missed: asked whether the harness is open source and where its
repository is, the model said its code "lives in the résumé's repository", a misreading of the notes' line about where the
résumé's own files live (no lookup was involved); the rubric now counts a stated location as made up, and every run on main
was graded again.

**The header, matched.** Same code and corpus, only the header changed, the 14 unanswerable questions five times each: the old
header ("answer only what they and your notes say") declined 70 of 70 and looked further by itself on 1 of 70; the new one
declined 69 of 70 and looked further on 11 of 70. Declining is a tie within one run's noise; the new header lets the model go
and look, as intended.

## Not in this system, and why

- **StateBlock's ranker (A)**, including its admission and digests: worse on every test, worse with conversation context.
- **Frenet curvature and torsion**, in any space: never above chance at marking topic changes, and no help in ranking.
  "Resonance" survives because the monitor is a control-theory detector (spectrum, coherence, who drives it), not a
  Frenet object.
- **Cutting arcs by SVD residual**: weaker than the jump, with longer arcs and more tokens.
- **Pasting the conversation text into the query**: dilutes it (6/10 vs 10/10).
- **Smoothing the monitor's observables**: hides period-2 failures.

## Open decisions (owner), with proposed defaults

1. **Corpus.** *Adopted 2026-10-26 (owner: "use up the corpus… whatever we need to test").* Start with the résumé, the harness, Quantlay and Axis case studies, and the design notes Ask already
   references (`ASK_SYSTEM`). Keep `corpus/` current in the same PR that changes a document.
2. **Monitor reads visitor traces.** Acceptable once P0 verifies the traces are tenant-scoped with no person
   identifiers. It derives scalars from data that already exists.
3. **Grading.** Sample 1 in 5 runs. The judge reward is for the monitor, not the answer, and full grading would double
   Ask's cost and latency.
4. **P2 labels.** Draft from the lab's rules; the owner corrects.
5. **History questions.** *Decided 2026-10-29 (owner: "purge the archive, that is not relevant"):* out of scope. The archive
   library, the header's pointer to it and the nine history questions are gone ("The archive dropped", below). The corpus is
   the current text, and git is its history.

## Review changes (2026-10-26)

1. **Superseded documents.** Removing them dropped change questions without saying so. They now go to a cold archive;
   the alternative is open decision 5.
2. **Recall ceiling.** Named as a known bound, measured in the lab (16/16, parity 14/14), and gated at ≥ 95% in P1 and
   P2, with a widen-or-vector-search path.
3. **Tuning vs testing.** P2 is split into P2a (tune) and P2b (test), with the weights frozen between them.
4. **Current arc.** Defined, with the expected behaviour on jump questions and a test in P2a.
5. **No-arc fallback.** The threshold τ is calibrated in P2a, and new-topic questions are added.
6. **Embeddings.** Per-turn vectors are cached in thread state; only new turns are embedded.
7. **Monitor floors.** Peaks need 12 or more exchanges, coherence 24 or more; shorter threads get low-confidence tags.
8. **Discrete observable.** Noted; smoothing rejected, because it hides the flip failure.
9. **Multiple testing.** Benjamini–Hochberg at q = 0.10 per flag.
10. **P1 questions.** Paraphrased, unanswerable, multi-hop and history questions added, with separate targets.
11. **P2 margins.** A 3-point non-inferiority margin, and the turn-by-turn baseline defined.

**From the lab after review.** The monitor's call order was fixed: peak first, and *decoupled* only when the visitor's
side varies. It now makes 16/16 planted retrieval calls.
