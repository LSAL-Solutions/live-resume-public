"""Retrieval lab for plan 022: plain cosine vs StateBlock's "Euler–Frenet" ranker (A) vs a Frenet–Serret ranker on
document trajectories (B), on the same corpus, the same embeddings and the same context budget.

Nothing here writes to the harness, the store or the cluster. It reads the corpus from a git ref, cuts it with the
harness's own chunker (`backend/vectors.py` `passages`, read from that ref), embeds it with the fleet's embedding
model (cached on disk), and ranks.

A is a port of `EulerFrenetTensorRetriever::retrieve` + `nodeActionTerms` + `edgeField` + the index builder's edge rules
+ `AttentionBudgetRouter::assign` (StateBlock, `stateBlockTensorNativeSessionMemory.cpp`). Its "curvature" is how much
an Euler path from a node toward the query bends under the graph's pull; its "normal" is a query-direction proxy.

B treats each document's passages, in order, as a discrete curve in embedding space and computes the generalized
Frenet–Serret frame along it: tangent T, principal normal N, binormal B, curvature kappa (chi_1) and torsion tau
(chi_2). It ranks with cosine plus two geometric nudges (does the document move toward the query here; is this a
turning point), and compresses flat (low-curvature) runs when it builds the context.
"""

from __future__ import annotations

import ast
import hashlib
import json
import subprocess
import urllib.error
import urllib.request
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
CACHE = HERE / ".cache"
HARNESS = Path.home() / "agent_harness"
EMBED_URL = "http://10.43.1.25:8604/v1"        # service vllm-embed in ns llm (the pinned ClusterIP; the host has no .internal resolver)
EMBED_MODEL = "nemotron-3-embed-1b"
EPS = 1e-9


# ---------------------------------------------------------------- corpus

@dataclass(frozen=True)
class Passage:
    pid: int            # index in the corpus
    doc: str            # file path in the repo
    n: int              # index within its document
    lines: tuple        # (first line, last line)
    text: str

    @property
    def tokens(self) -> int:
        return max(1, len(self.text) // 4)

    @property
    def key(self) -> str:
        return f"{short(self.doc)}#{self.n}"


def short(doc: str) -> str:
    name = doc.rsplit("/", 1)[-1]
    return name[:-3] if name.endswith(".md") else name


def git(repo, *args) -> str:
    return subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True, check=True).stdout


def harness_chunker(repo=HARNESS, ref="origin/main"):
    """The production chunker (`VectorBackend`'s `passages`), read from the harness at `ref`, so the lab cuts text
    exactly as the vector library does."""
    tree = ast.parse(git(repo, "show", f"{ref}:src/agent_harness/backend/vectors.py"))
    keep = [n for n in tree.body
            if (isinstance(n, ast.Assign) and any(getattr(t, "id", "") == "PASSAGE_CHARS" for t in n.targets))
            or (isinstance(n, ast.FunctionDef) and n.name == "passages")]
    scope: dict = {}
    exec(compile(ast.Module(body=keep, type_ignores=[]), "vectors.py", "exec"), scope)
    return scope["passages"]


def load_corpus(repo=HARNESS, ref="origin/main", include=("docs", "README.md"), exclude=("THIRD_PARTY_NOTICES",)):
    files = [f for f in git(repo, "ls-tree", "-r", "--name-only", ref, "--", *include).splitlines()
             if f.endswith(".md") and not any(e in f for e in exclude)]
    cut = harness_chunker(repo, ref)
    out: list[Passage] = []
    for f in sorted(files):
        for n, (first, last, body) in enumerate(cut(git(repo, "show", f"{ref}:{f}"))):
            out.append(Passage(len(out), f, n, (first, last), body))
    return out


# ---------------------------------------------------------------- embeddings

def unit_rows(M):
    n = np.linalg.norm(M, axis=-1, keepdims=True)
    return M / np.where(n > EPS, n, 1.0)


def unit(v):
    n = float(np.linalg.norm(v))
    return v / n if n > EPS else np.zeros_like(v)


class Embedder:
    """The fleet's embedding model over its OpenAI-compatible API, with Nemotron-3-Embed's prompts on each side
    (`passage: `, `query: `) as the harness puts them, and a disk cache so reruns don't re-embed."""

    PREFIX = {"passage": "passage: ", "query": "query: "}

    def __init__(self, url=EMBED_URL, model=EMBED_MODEL, dims=1024, cache=CACHE / "embeddings.npz", batch=32, timeout=180):
        self.url, self.model, self.dims, self.cache, self.batch, self.timeout = url.rstrip("/"), model, dims, Path(cache), batch, timeout
        self.send_dims = True
        self._mem: dict[str, np.ndarray] = {}
        if self.cache.exists():
            z = np.load(self.cache, allow_pickle=False)
            self._mem = dict(zip(z["keys"].tolist(), z["vecs"]))

    def _key(self, text):
        return hashlib.sha1(f"{self.model}|{self.dims}|{text}".encode()).hexdigest()

    def _post(self, inputs):
        body = {"model": self.model, "input": inputs}
        if self.dims and self.send_dims:
            body["dimensions"] = self.dims
        req = urllib.request.Request(self.url + "/embeddings", data=json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                data = json.load(r)["data"]
        except urllib.error.HTTPError:
            if not self.send_dims:
                raise
            self.send_dims = False          # the server won't truncate: take the full vector and truncate here
            return self._post(inputs)
        vecs = [np.asarray(d["embedding"], dtype=np.float32) for d in sorted(data, key=lambda d: d["index"])]
        return [v[: self.dims] if self.dims else v for v in vecs]

    def embed(self, texts, kind="passage"):
        full = [self.PREFIX[kind] + t for t in texts]
        keys = [self._key(t) for t in full]
        todo = [i for i, k in enumerate(keys) if k not in self._mem]
        for s in range(0, len(todo), self.batch):
            chunk = todo[s:s + self.batch]
            for i, v in zip(chunk, self._post([full[i] for i in chunk])):
                self._mem[keys[i]] = v
        if todo:
            self.cache.parent.mkdir(parents=True, exist_ok=True)
            ks = list(self._mem)
            np.savez(self.cache, keys=np.array(ks), vecs=np.stack([self._mem[k] for k in ks]))
        return unit_rows(np.stack([self._mem[k] for k in keys]).astype(np.float64))


def coords(X, dims=None):
    """Matryoshka truncation (Nemotron-3-Embed's first `dims`), re-normalised. None keeps every dimension."""
    return unit_rows(X[:, :dims]) if dims else X


# ---------------------------------------------------------------- candidates (shared by every method)

@dataclass
class Budget:
    """The context Ask gets, the same for every method: passages, documents, tokens."""
    nodes: int = 8
    pages: int = 4
    tokens: int = 6000


def candidate_set(P, X, q, k=64, expand_top=32, max_nodes=128):
    """pgvector's stage: the top `k` by cosine, plus the passages either side of the best `expand_top` (the
    temporal neighbours the trajectory needs), at most `max_nodes` (the port's bound)."""
    cos = X @ q
    order = list(np.argsort(-cos))
    picked = order[:k]
    have = set(picked)
    by_doc = defaultdict(dict)
    for p in P:
        by_doc[p.doc][p.n] = p.pid
    for pid in order[:expand_top]:
        p = P[pid]
        for nb in (p.n - 1, p.n + 1):
            j = by_doc[p.doc].get(nb)
            if j is not None and j not in have and len(picked) < max_nodes:
                picked.append(j)
                have.add(j)
    return [int(i) for i in picked]


# ---------------------------------------------------------------- A: StateBlock's Euler–Frenet ranker

@dataclass
class AConfig:
    # TensorNativeSessionMemoryConfig defaults
    euler_step: float = 0.25
    euler_steps: int = 6
    w_query: float = 1.0                # attractionQueryWeight
    w_graph: float = 0.35               # attractionProjectWeight
    project_boost: float = 0.45         # correctionBoost (C++: for the current project)
    stale: float = 0.75
    contradiction: float = 0.90
    duplicate: float = 0.25
    low_authority: float = 0.35
    high_cost: float = 0.25
    dense_floor: float = 0.78
    sparse_floor: float = 0.55
    summary_floor: float = 0.25
    # index builder (buildFromMetadata)
    temporal_radius: int = 8
    semantic_topk: int = 16
    same_source_cap: int = 8            # kIndexCandidateCap
    max_out_edges: int = 64
    coord_dims: int | None = 256        # the passage coordinate: a Matryoshka truncation (plan D3)


@dataclass
class ANode:
    """A SessionTrajectoryNode for one passage. The evidence attributes default to neutral: this corpus has no
    manifest, so the comparison isolates the geometry."""
    pid: int
    doc: str
    n: int
    begin: int
    end: int
    tokens: int
    coord: np.ndarray
    salience: float = 1.0
    staleness: float = 0.0
    authority: float = 1.0
    cost: float = 0.0
    duplicate: bool = False
    contradicted: bool = False
    correction: bool = False
    allowed: bool = True
    project: str | None = None


@dataclass(frozen=True)
class AEdge:
    src: int
    dst: int
    kind: str           # temporal, same_source, semantic (+ cites, supports, summarizes, corrects, contradicts, lineage)
    weight: float


def a_nodes(P, Xc, pids):
    """Each passage's `project` is its document: a thread is a session, so `run_a(project=<that thread>)` gives the
    current session's passages StateBlock's same-project reward and query boost."""
    return {i: ANode(i, P[i].doc, P[i].n, P[i].lines[0], P[i].lines[1], P[i].tokens, Xc[i], project=P[i].doc) for i in pids}


def a_edges(nodes, cfg: AConfig, links=()):
    """The index builder's rules, on passages: temporal adjacency within a document (0.20/(j-i) forward, half back),
    same source (0.30, up to 8 per node, nearest first), manifest links, semantic top-16 (0.25*cos); at most 64
    out-edges per node, in that order."""
    out_deg, seen, edges = Counter(), set(), []

    def add(a, b, kind, w):
        if a == b or out_deg[a] >= cfg.max_out_edges or (a, b, kind) in seen or w <= 0:
            return
        seen.add((a, b, kind))
        edges.append(AEdge(a, b, kind, float(w)))
        out_deg[a] += 1

    by_doc = defaultdict(list)
    for nd in nodes.values():
        by_doc[nd.doc].append(nd)
    for group in by_doc.values():
        group.sort(key=lambda nd: nd.n)
        for i, a in enumerate(group):
            for b in group[i + 1:]:
                gap = b.n - a.n
                if gap > cfg.temporal_radius:
                    break
                add(a.pid, b.pid, "temporal", 0.20 / gap)
                add(b.pid, a.pid, "temporal", 0.10 / gap)
    for link in links:                                  # manifest links, when a corpus has them
        add(link.src, link.dst, link.kind, link.weight)
    for group in by_doc.values():
        for a in group:
            near = sorted((b for b in group if b.pid != a.pid), key=lambda b: abs(b.n - a.n))[: cfg.same_source_cap]
            for b in near:
                add(a.pid, b.pid, "same_source", 0.30)
    ids = list(nodes)
    C = np.stack([nodes[i].coord for i in ids])
    S = C @ C.T
    for r, a in enumerate(ids):
        for c in np.argsort(-S[r])[: cfg.semantic_topk + 1]:
            if ids[c] != a and S[r, c] > 0:
                add(a, ids[c], "semantic", 0.25 * S[r, c])
    return edges


def _graph_field(nodes, edges, pid):
    x = nodes[pid].coord
    g = np.zeros_like(x)
    for e in edges:
        if e.src == pid and e.dst in nodes:
            g += (-1.0 if e.kind == "contradicts" else 1.0) * e.weight * (nodes[e.dst].coord - x)
    return g


def _action_terms(nodes, edges, pid):
    t = Counter()
    nd = nodes[pid]
    for e in edges:
        out, inc = e.src == pid, e.dst == pid
        if not (out or inc):
            continue
        nb = nodes.get(e.dst if out else e.src)
        if e.kind in ("cites", "supports"):
            t["support"] += e.weight * (0.35 if inc else 0.50)
        elif e.kind == "corrects":
            t["correction"] += e.weight * (0.45 if out else 0.12)
        elif e.kind == "lineage":
            t["lineage"] += e.weight * 0.18
        elif e.kind in ("summarizes", "expands"):
            t["summary"] += e.weight * 0.12
        elif e.kind == "contradicts":
            t["contradiction"] += e.weight * 0.65
        elif e.kind == "temporal" and nb is not None:
            t["time_jump"] += e.weight * min(1.0, abs(nd.begin - nb.begin) / max(1, nd.end, nb.end))
            if nd.doc != nb.doc:
                t["source_switch"] += e.weight * 0.25
    return t


def _cos(a, b):
    na, nb = np.linalg.norm(a), np.linalg.norm(b)
    return 0.0 if na < EPS or nb < EPS else float(np.clip(a @ b / (na * nb), -1, 1))


def a_rank(nodes, edges, q, cfg: AConfig, budget: Budget, project=None):
    """EulerFrenetTensorRetriever::retrieve for every node: Euler steps toward the query under the graph's pull, the
    path's turning ('curvature'), and the action reward and cost. Rows sorted best first (ties by pid)."""
    rows = []
    for pid, nd in nodes.items():
        x = nd.coord
        g = _graph_field(nodes, edges, pid)
        f = cfg.w_query * (q - x) + cfg.w_graph * g
        same_project = project is not None and nd.project == project
        if same_project:
            f = f + cfg.project_boost * q
        pos, prev, curv, path = x.copy(), np.zeros_like(x), 0.0, [x.copy()]
        for step in range(cfg.euler_steps):
            t = unit(f)
            if step:
                curv += float(np.linalg.norm(t - prev))
            pos = pos + cfg.euler_step * t
            path.append(pos.copy())
            f = (q - pos) + 0.5 * g
            prev = t
        curv /= max(1, cfg.euler_steps)
        agree = float(np.clip((_cos(x, q) + 1) / 2, 0, 1))
        basin = float(np.linalg.norm(q - pos))
        coherence = float(np.clip(1 - basin / (np.linalg.norm(q) + 1), 0, 1))
        destructive = 1.0 if nd.contradicted else float(np.clip(-_cos(q, g), 0, 1))
        terms = _action_terms(nodes, edges, pid)
        repulsion = (cfg.stale * nd.staleness + cfg.duplicate * nd.duplicate + cfg.low_authority * (1 - nd.authority)
                     + cfg.high_cost * nd.cost + cfg.contradiction * nd.contradicted + (0 if nd.allowed else 10.0))
        reward = (agree + (0.15 if same_project else 0) + (0.35 if nd.correction else 0) + 0.05 * nd.salience
                  + terms["support"] + terms["correction"] + terms["lineage"] + terms["summary"] + 0.10 * coherence)
        cost = (repulsion + 0.2 * curv + nd.cost + 0.20 * (1 - agree) + 0.15 * terms["time_jump"]
                + terms["source_switch"] + terms["contradiction"] + 0.25 * nd.tokens / budget.tokens)
        rows.append(dict(pid=pid, doc=nd.doc, n=nd.n, score=reward - cost, reward=reward, cost=cost, curvature=curv,
                         basin=basin, coherence=coherence, agreement=agree, destructive=destructive,
                         graph_pull=float(np.linalg.norm(g)), time_jump=terms["time_jump"], tokens=nd.tokens,
                         cosine=_cos(x, q), path=np.array(path)))
    rows.sort(key=lambda r: (-r["score"], r["pid"]))
    return rows


def a_mode(row, cfg: AConfig, nd: ANode):
    """AttentionBudgetRouter::assign."""
    if not nd.allowed or row["score"] < 0:
        return "cold_no_load"
    if nd.contradicted or row["destructive"] > 0.55:
        return "contradiction_check"
    if row["score"] >= cfg.dense_floor and row["curvature"] < 0.25:
        return "dense_local"
    if row["score"] >= cfg.sparse_floor:
        return "sparse_anchor_expansion"
    if row["score"] >= cfg.summary_floor:
        return "linear_span_scan" if nd.end > nd.begin else "summary_only"
    return "summary_only"


def a_select(rows, nodes, cfg: AConfig, budget: Budget):
    """retrieve()'s selection: the best `nodes`, then the page (document) loop, which stops at the first node whose
    document would exceed the cap (as the C++ does). The token cap is the plan's addition. Every row gets a mode;
    rows not admitted are 'cold'."""
    head = rows[: budget.nodes]
    docs, admitted, tokens = [], [], 0
    for r in head:
        if r["doc"] not in docs:
            if len(docs) >= budget.pages:
                break
            docs.append(r["doc"])
        if tokens + r["tokens"] > budget.tokens:
            continue
        tokens += r["tokens"]
        admitted.append(r["pid"])
    keep = set(admitted)
    for r in rows:
        r["mode"] = a_mode(r, cfg, nodes[r["pid"]]) if r["pid"] in keep else "cold"
        r["selected"] = r["pid"] in keep
    return admitted


def run_a(P, X, q, cfg=AConfig(), budget=Budget(), pids=None, project=None):
    Xc, qc = coords(X, cfg.coord_dims), unit(q[: cfg.coord_dims]) if cfg.coord_dims else q
    pids = pids if pids is not None else candidate_set(P, X, q)
    nodes = a_nodes(P, Xc, pids)
    edges = a_edges(nodes, cfg)
    rows = a_rank(nodes, edges, qc, cfg, budget, project)
    selected = a_select(rows, nodes, cfg, budget)
    return dict(method="A", nodes=nodes, edges=edges, rows=rows, selected=selected, q=qc)


# ---------------------------------------------------------------- B: Frenet–Serret on document trajectories

@dataclass
class BConfig:
    smooth: bool = True                 # [1,2,1]/4 along the passage order before differencing (the noise caveat)
    coord_dims: int | None = None       # the frame in the full embedding (None) or a Matryoshka truncation
    w_tangent: float = 0.10             # + w * (q . T): the document moves toward the query here
    w_anchor: float = 0.05              # + w if the passage is a turning point (curvature peak)
    w_binormal: float = 0.0             # - w * |q . B|: off by default; the feature is shown
    anchor_quantile: float = 0.75       # a curvature peak above this quantile of its document is an anchor
    spike_quantile: float = 0.90        # torsion above this quantile is a topic-shift spike (an arc boundary)
    compress_cos: float = 0.90          # a flat-run neighbour this similar to an admitted passage is compressed


def _diff(A):
    D = np.empty_like(A)
    D[1:-1] = (A[2:] - A[:-2]) / 2
    D[0], D[-1] = A[1] - A[0], A[-1] - A[-2]
    return D


def _smooth(A):
    if len(A) < 3:
        return A.copy()
    pad = np.vstack([A[:1], A, A[-1:]])
    return (pad[:-2] + 2 * pad[1:-1] + pad[2:]) / 4


def frenet_frame(X, smooth=True):
    """The generalized Frenet–Serret frame of an ordered sequence of points (rows of X) in R^d: tangent T, principal
    normal N, binormal B (Gram–Schmidt on the derivatives), curvature kappa = chi_1 = |T'_perp| / |x'| and torsion
    tau = chi_2 = |N'_perp| / |x'|. NaN where undefined: fewer than 3 points, kappa ~ 0 (no normal), or no binormal."""
    m, d = X.shape
    nan = np.full(m, np.nan)
    if m < 3:
        return dict(T=np.full((m, d), np.nan), N=np.full((m, d), np.nan), B=np.full((m, d), np.nan),
                    kappa=nan.copy(), tau=nan.copy(), speed=nan.copy())
    Y = _smooth(X) if smooth else X
    V = _diff(Y)
    speed = np.linalg.norm(V, axis=1)
    T = V / np.maximum(speed, EPS)[:, None]
    dT = _diff(T)
    dT_perp = dT - (dT * T).sum(1, keepdims=True) * T
    k_norm = np.linalg.norm(dT_perp, axis=1)
    kappa = np.where(k_norm > 1e-6, k_norm / np.maximum(speed, EPS), np.nan)
    N = np.where((k_norm > 1e-6)[:, None], dT_perp / np.maximum(k_norm, EPS)[:, None], np.nan)
    dN = _diff(np.nan_to_num(N))
    dN_perp = dN - (dN * T).sum(1, keepdims=True) * T - (dN * np.nan_to_num(N)).sum(1, keepdims=True) * np.nan_to_num(N)
    b_norm = np.linalg.norm(dN_perp, axis=1)
    ok_b = (b_norm > 1e-6) & np.isfinite(kappa)
    B = np.where(ok_b[:, None], dN_perp / np.maximum(b_norm, EPS)[:, None], np.nan)
    tau = np.where(ok_b, b_norm / np.maximum(speed, EPS), np.nan)
    if m < 4:
        tau[:] = np.nan
    return dict(T=T, N=N, B=B, kappa=kappa, tau=tau, speed=speed)


@dataclass
class Frames:
    """Every passage's frame, curvature, torsion, anchor and arc, aligned with the corpus."""
    T: np.ndarray
    N: np.ndarray
    B: np.ndarray
    kappa: np.ndarray
    tau: np.ndarray
    anchor: np.ndarray        # curvature peak above its document's anchor quantile
    spike: np.ndarray         # torsion above its document's spike quantile
    arc: np.ndarray           # arc id within its document (boundaries at anchors and spikes)
    flat: np.ndarray          # curvature at or below its document's median
    per_doc: dict = field(default_factory=dict)


def corpus_frames(P, X, cfg: BConfig = BConfig()):
    Xc = coords(X, cfg.coord_dims)
    n, d = Xc.shape
    T, N, B = (np.full((n, d), np.nan) for _ in range(3))
    kappa, tau = np.full(n, np.nan), np.full(n, np.nan)
    anchor, spike, flat = np.zeros(n, bool), np.zeros(n, bool), np.zeros(n, bool)
    arc = np.zeros(n, int)
    by_doc = defaultdict(list)
    for p in P:
        by_doc[p.doc].append(p.pid)
    per_doc = {}
    for doc, ids in by_doc.items():
        ids = sorted(ids, key=lambda i: P[i].n)
        fr = frenet_frame(Xc[ids], smooth=cfg.smooth)
        T[ids], N[ids], B[ids], kappa[ids], tau[ids] = fr["T"], fr["N"], fr["B"], fr["kappa"], fr["tau"]
        k, t = fr["kappa"], fr["tau"]
        if np.isfinite(k).sum() >= 3:
            kq, km = np.nanquantile(k, cfg.anchor_quantile), np.nanmedian(k)
            for j in range(len(ids)):
                left = k[j - 1] if j > 0 else -np.inf
                right = k[j + 1] if j + 1 < len(ids) else -np.inf
                if np.isfinite(k[j]) and k[j] >= kq and k[j] >= np.nan_to_num(left, nan=-np.inf) and k[j] >= np.nan_to_num(right, nan=-np.inf):
                    anchor[ids[j]] = True
                flat[ids[j]] = bool(np.isfinite(k[j]) and k[j] <= km)
        if np.isfinite(t).sum() >= 3:
            tq = np.nanquantile(t, cfg.spike_quantile)
            for j in range(len(ids)):
                spike[ids[j]] = bool(np.isfinite(t[j]) and t[j] >= tq)
        a = 0
        for j, i in enumerate(ids):
            if j and (anchor[i] or spike[i]):
                a += 1
            arc[i] = a
        per_doc[doc] = dict(ids=ids, kappa=k, tau=t)
    return Frames(T, N, B, kappa, tau, anchor, spike, arc, flat, per_doc)


def b_rank(P, X, fr: Frames, q, pids, cfg: BConfig = BConfig()):
    Xc = coords(X, cfg.coord_dims)
    qc = unit(q[: cfg.coord_dims]) if cfg.coord_dims else q
    rows = []
    for pid in pids:
        cos = float(Xc[pid] @ qc)
        tan = float(np.nan_to_num(fr.T[pid] @ qc))
        nor = float(np.nan_to_num(fr.N[pid] @ qc))
        bino = float(np.nan_to_num(fr.B[pid] @ qc))
        score = cos + cfg.w_tangent * tan + cfg.w_anchor * float(fr.anchor[pid]) - cfg.w_binormal * abs(bino)
        rows.append(dict(pid=pid, doc=P[pid].doc, n=P[pid].n, score=score, cosine=cos, tangent=tan, normal=nor,
                         binormal=bino, kappa=float(fr.kappa[pid]), tau=float(fr.tau[pid]), anchor=bool(fr.anchor[pid]),
                         spike=bool(fr.spike[pid]), arc=int(fr.arc[pid]), flat=bool(fr.flat[pid]), tokens=P[pid].tokens))
    rows.sort(key=lambda r: (-r["score"], r["pid"]))
    return rows


def b_select(rows, X, budget: Budget, cfg: BConfig = BConfig()):
    """Score order under the same caps as A; a passage in a flat run, next to an admitted passage of its document
    and nearly the same (cosine > compress_cos), is compressed: it adds tokens and little meaning."""
    Xc = coords(X, cfg.coord_dims)
    docs, admitted, tokens = [], [], 0
    for r in rows:
        r["mode"], r["selected"] = "left", False
    for r in rows:
        if len(admitted) >= budget.nodes:
            break
        twin = next((a for a in admitted if a["doc"] == r["doc"] and abs(a["n"] - r["n"]) == 1), None)
        if twin is not None and r["flat"] and twin["flat"] and float(Xc[r["pid"]] @ Xc[twin["pid"]]) > cfg.compress_cos:
            r["mode"] = "compressed"
            continue
        if r["doc"] not in docs:
            if len(docs) >= budget.pages:
                continue
            docs.append(r["doc"])
        if tokens + r["tokens"] > budget.tokens:
            continue
        tokens += r["tokens"]
        r["mode"], r["selected"] = ("anchor" if r["anchor"] else "arc"), True
        admitted.append(r)
    return [r["pid"] for r in admitted]


def run_b(P, X, fr: Frames, q, cfg=BConfig(), budget=Budget(), pids=None):
    pids = pids if pids is not None else candidate_set(P, X, q)
    rows = b_rank(P, X, fr, q, pids, cfg)
    selected = b_select(rows, X, budget, cfg)
    return dict(method="B", rows=rows, selected=selected)


def run_cosine(P, X, q, budget=Budget(), pids=None):
    pids = pids if pids is not None else candidate_set(P, X, q)
    rows = sorted((dict(pid=i, doc=P[i].doc, n=P[i].n, score=float(X[i] @ q), tokens=P[i].tokens) for i in pids),
                  key=lambda r: (-r["score"], r["pid"]))
    docs, admitted, tokens = [], [], 0
    for r in rows:
        r["selected"] = False
        if len(admitted) >= budget.nodes:
            continue
        if r["doc"] not in docs:
            if len(docs) >= budget.pages:
                continue
            docs.append(r["doc"])
        if tokens + r["tokens"] > budget.tokens:
            continue
        tokens += r["tokens"]
        r["selected"] = True
        admitted.append(r["pid"])
    return dict(method="cosine", rows=rows, selected=admitted)


# ---------------------------------------------------------------- topic shifts along a thread

def curve_signals(Y, smooth=True):
    """Along an ordered sequence of embeddings: Frenet curvature, torsion, and the step length |y_i - y_{i-1}| (how far
    each point jumps from the one before; NaN for the first)."""
    fr = frenet_frame(Y, smooth=smooth)
    step = np.r_[np.nan, np.linalg.norm(np.diff(Y, axis=0), axis=1)]
    return dict(kappa=fr["kappa"], tau=fr["tau"], step=step)


def peaks(signal, k):
    """The `k` highest local maxima of a signal (NaN never a peak)."""
    s = np.nan_to_num(np.asarray(signal, float), nan=-np.inf)
    idx = [i for i in range(len(s)) if np.isfinite(s[i]) and (i == 0 or s[i] >= s[i - 1]) and (i == len(s) - 1 or s[i] >= s[i + 1])]
    return sorted(sorted(idx, key=lambda i: -s[i])[:k])


def boundary_auc(signal, truth, lookback=0):
    """Does the signal score the true topic changes above every other position? The AUC over positions (0.5 = no
    better than chance, 1 = every change scores above every non-change). `lookback` lets a peak up to that many
    positions before a change count for it (a curvature peak can sit on the turn before the jump)."""
    s = np.asarray(signal, float)
    m = len(s)
    score = np.array([np.nanmax(s[max(0, i - lookback):i + 1]) if np.isfinite(s[max(0, i - lookback):i + 1]).any() else np.nan
                      for i in range(m)])
    ok = np.isfinite(score)
    pos = [score[i] for i in range(m) if ok[i] and i in set(truth)]
    neg = [score[i] for i in range(m) if ok[i] and i not in set(truth)]
    if not pos or not neg:
        return float("nan")
    return float(np.mean([(p > n) + 0.5 * (p == n) for p in pos for n in neg]))


def boundary_eval(signal, truth, tol=1, k=None):
    """How well a signal's peaks find the true topic changes: take as many peaks as there are true changes; a peak
    counts if it is within `tol` positions of a true change. `chance` is the precision of a random position."""
    truth = list(truth)
    k = k or len(truth)
    picks = peaks(signal, k)
    near = lambda i, pts: any(abs(i - j) <= tol for j in pts)
    m = len(signal)
    return dict(picks=picks, precision=np.mean([near(i, truth) for i in picks]) if picks else 0.0,
                recall=np.mean([near(j, picks) for j in truth]) if truth else float("nan"),
                chance=np.mean([near(i, truth) for i in range(m)]))


# ---------------------------------------------------------------- query as a curve

def query_curvature(Q):
    """Mean curvature of a conversation's query embeddings, in order (the pasted note's 'query as a curve'): low means
    a straight, well-defined direction (a narrow search is enough), high means a wandering one (search wider)."""
    fr = frenet_frame(Q, smooth=False)
    return float(np.nanmean(fr["kappa"])) if np.isfinite(fr["kappa"]).any() else float("nan")


# ---------------------------------------------------------------- evaluation

@dataclass(frozen=True)
class Question:
    text: str
    expected: tuple           # documents that answer it
    must_contain: str         # a phrase the expected document must hold (checks the label)


def doc_rank(rows, expected):
    seen = []
    for r in rows:
        if r["doc"] not in seen:
            seen.append(r["doc"])
            if r["doc"] in expected:
                return len(seen)
    return None


def answer_passages(P, qq: Question):
    """The passages that hold the answer: in an expected document and containing the question's check phrase."""
    return {p.pid for p in P if p.doc in qq.expected and qq.must_contain.lower() in p.text.lower()}


def passage_label(P, pid, qq: Question, gold):
    return "ANSWER" if pid in gold else ("same doc" if P[pid].doc in qq.expected else "other doc")


def evaluate(P, X, fr, questions, embedder, a_cfg=AConfig(), b_cfg=BConfig(), budget=Budget(), with_contexts=False,
             sessions=None):
    """Per question and method: the document-level ranking, and what the context lets in, passage by passage
    (answer passages, passages from the right document, passages from other documents), and how much of it is the
    same as cosine's context. `with_contexts` also returns each context's passages, labelled. `sessions` maps a
    question's text to the thread it is asked in; those questions also run 'A+session' (A with that thread as its
    current project)."""
    import pandas as pd
    Q = embedder.embed([qq.text for qq in questions], kind="query")
    out, contexts = [], []
    for qq, q in zip(questions, Q):
        gold = answer_passages(P, qq)
        pids = candidate_set(P, X, q)
        results = [run_cosine(P, X, q, budget, pids), run_a(P, X, q, a_cfg, budget, pids), run_b(P, X, fr, q, b_cfg, budget, pids)]
        if sessions and qq.text in sessions:
            boosted = run_a(P, X, q, a_cfg, budget, pids, project=sessions[qq.text])
            boosted["method"] = "A+session"
            results.insert(2, boosted)
        base = set(results[0]["selected"])
        for res in results:
            rank = doc_rank(res["rows"], set(qq.expected))
            sel = res["selected"]
            s = set(sel)
            out.append(dict(question=qq.text, method=res["method"], doc_rank=rank, hit1=rank == 1,
                            hit3=rank is not None and rank <= 3, rr=0.0 if rank is None else 1 / rank,
                            context_hit=any(P[i].doc in qq.expected for i in sel),
                            answer_in_context=bool(s & gold), answers_admitted=len(s & gold), answers_total=len(gold),
                            same_doc_admitted=sum(P[i].doc in qq.expected for i in sel),
                            other_doc_admitted=sum(P[i].doc not in qq.expected for i in sel),
                            same_as_cosine=len(s & base) / len(s | base) if s | base else 1.0,
                            context_passages=len(sel), context_docs=len({P[i].doc for i in sel}),
                            context_tokens=sum(P[i].tokens for i in sel),
                            expected_passages=sum(P[i].doc in qq.expected for i in sel)))
            if with_contexts:
                contexts.append(dict(question=qq.text, method=res["method"], selected=list(sel),
                                     added=sorted(s - base), dropped=sorted(base - s),
                                     labels={i: passage_label(P, i, qq, gold) for i in s | base}))
    df = pd.DataFrame(out)
    return (df, contexts) if with_contexts else df
