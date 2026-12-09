"""Two steps for a question asked inside a conversation (lab 022):

1. **The conversation's frame.** The thread so far, plus the new question as its latest point, is a curve. The
   step length (how far each turn jumps from the one before, the signal that found topic changes in section 9a) cuts
   it into arcs. The frame says whether the question continues the current arc or jumps back to an earlier one, which
   arc it belongs to, and the direction the conversation is travelling (the tangent at the question).
2. **The knowledge, searched with that.** The arc's turns become context for the search over the knowledge (the
   harness docs): the question is embedded together with them ('text'), or its vector is pulled toward the arc
   ('blend'), or left alone ('bare', the baseline). Then cosine, A and B rank the knowledge as before.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

import frenet_lab as L


# ---------------------------------------------------------------- subspaces (SVD)

def subspace(V, energy=0.9, kmax=4):
    """An orthonormal basis (d x k) for the span of the rows of V: the fewest top singular directions holding
    `energy` of their squared length, at most `kmax`."""
    V = np.atleast_2d(V)
    _, s, Vt = np.linalg.svd(V, full_matrices=False)
    share = np.cumsum(s ** 2) / max(float(np.sum(s ** 2)), 1e-12)
    k = int(min(kmax, np.searchsorted(share, energy) + 1, len(s)))
    return Vt[:k].T


def captured(B, x):
    """How much of x lies in the subspace B: |B^T x| / |x|, the cosine of the angle between x and the subspace."""
    return float(np.linalg.norm(B.T @ x) / max(float(np.linalg.norm(x)), 1e-12))


def subspace_residual(Y, window=4, energy=0.9, kmax=3):
    """For each point, the share of it outside the subspace of the `window` points before it (1 - captured^2):
    0 when the recent topic already spans it, near 1 when it opens a direction the recent turns don't have."""
    r = np.full(len(Y), np.nan)
    for i in range(1, len(Y)):
        r[i] = 1 - captured(subspace(Y[max(0, i - window):i], energy, kmax), Y[i]) ** 2
    return r


def svd_coords(Y, k):
    """The points in the sequence's own top-k principal directions (centred SVD): the note's 'reduce first'."""
    Yc = Y - Y.mean(0)
    _, _, Vt = np.linalg.svd(Yc, full_matrices=False)
    return Yc @ Vt[:k].T


def arc_similarity(X, arcs, energy=0.9, kmax=4):
    """Between every two arcs, the mean cosine of the principal angles between their subspaces (1 = same span)."""
    Bs = [subspace(X[a], energy, kmax) for a in arcs]
    return np.array([[float(np.mean(np.linalg.svd(Bi.T @ Bj, compute_uv=False))) for Bj in Bs] for Bi in Bs])


@dataclass
class ConvFrame:
    turns: list                 # the conversation so far, 'Who: text'
    X: np.ndarray               # their embeddings (the stored, passage side)
    step: np.ndarray            # step length into each point: the turns, then the question last
    kappa: np.ndarray
    tau: np.ndarray
    threshold: float            # a jump at least this long starts a new arc
    arcs: list                  # turn indexes of each arc, in order
    q_step: float               # the question's jump from the last turn
    continues: bool             # the question stays on the current arc
    arc_scores: np.ndarray      # how well the question matches each arc (its best turn)
    chosen: int                 # the arc used as conversation context
    tangent: np.ndarray         # the conversation's direction at the question (Frenet T)
    signal_name: str = "jump from the turn before"
    bases: list = None          # each arc's subspace (d x k)

    @property
    def context(self):
        return self.arcs[self.chosen]

    @property
    def basis(self):
        return self.bases[self.chosen]


def conversation_frame(turns, question, E, quantile=0.75, recency=0.10, arcs_by="step", pick_by="turn",
                       energy=0.9, kmax=4, window=4):
    """Step 1, with the SVD options: `arcs_by` 'step' (a long jump from the turn before starts an arc) or 'svd' (a
    turn mostly outside the subspace of the 4 turns before it starts an arc); `pick_by` 'turn' (the arc with the best
    single turn) or 'subspace' (the arc whose subspace captures most of the question). Either way an arc starts only
    on the person's turn, and the current arc gets `recency`."""
    X = E.embed(turns)
    qp = E.embed([question])[0]
    qq = E.embed([question], kind="query")[0]
    Y = np.vstack([X, qp])
    sig = L.curve_signals(Y, smooth=False)
    if arcs_by == "step":
        signal, name = sig["step"], "jump from the turn before"
    elif arcs_by == "svd":
        signal, name = subspace_residual(Y, window, energy, kmax=3), "share outside the recent subspace"
    else:
        raise ValueError(arcs_by)
    inner = signal[1:len(turns)]
    thr = float(np.nanquantile(inner, quantile)) if np.isfinite(inner).any() else np.inf
    asks = [not t.startswith(("Ask:", "Claude:", "Assistant:")) for t in turns]
    arcs, cur = [], [0]
    for i in range(1, len(turns)):
        if signal[i] >= thr and asks[i]:
            arcs.append(cur)
            cur = [i]
        else:
            cur.append(i)
    arcs.append(cur)
    bases = [subspace(X[a], energy, kmax) for a in arcs]
    if pick_by == "turn":
        scores = np.array([max(float(X[i] @ qq) for i in a) for a in arcs])
    elif pick_by == "subspace":
        scores = np.array([captured(B, qq) for B in bases])
    else:
        raise ValueError(pick_by)
    chosen = int(np.argmax(scores + recency * (np.arange(len(arcs)) == len(arcs) - 1)))
    tangent = L.frenet_frame(Y, smooth=True)["T"][-1]
    return ConvFrame(list(turns), X, signal, sig["kappa"], sig["tau"], thr, arcs, float(signal[-1]),
                     bool(signal[-1] < thr), scores, chosen, tangent, name, bases)


def knowledge_query(question, frame: ConvFrame, E, how="text", last=4, weight=0.5):
    """Step 2's query: 'bare' (the question alone), 'text' (the question embedded with the arc's last turns),
    'blend' (the question's vector pulled toward the arc's centroid, one direction), 'subspace' (pulled toward the
    question's own projection onto the arc's subspace: the part of the question that lies in the topic's span)."""
    q = E.embed([question], kind="query")[0]
    if how == "bare":
        return q
    turns = [frame.turns[i] for i in frame.context][-last:]
    if how == "text":
        return E.embed([question + "\n\nEarlier in this conversation:\n" + "\n".join(turns)], kind="query")[0]
    if how == "blend":
        return L.unit(q + weight * L.unit(frame.X[frame.context].mean(0)))
    if how == "subspace":
        B = frame.basis
        return L.unit(q + weight * L.unit(B @ (B.T @ q)))
    raise ValueError(how)


def _greedy(rows, P, budget):
    """run_cosine's admission: score order under the passage, document and token caps."""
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
    return admitted


def search_knowledge(P, X, fr, q, method, frame=None, a_cfg=L.AConfig(), b_cfg=L.BConfig(), budget=L.Budget(),
                     w_direction=0.10, w_subspace=0.0):
    """Rank the knowledge with one method. 'B+direction' adds the conversation's direction: + w * (passage . tangent).
    `w_subspace` > 0 adds, for cosine and B, + w * (how much of the passage lies in the chosen arc's subspace)."""
    pids = L.candidate_set(P, X, q)
    if w_subspace and frame is not None and method in ("cosine", "B"):
        res = L.run_cosine(P, X, q, budget, pids) if method == "cosine" else L.run_b(P, X, fr, q, b_cfg, budget, pids)
        B = frame.basis
        for r in res["rows"]:
            r["in_arc_subspace"] = captured(B, X[r["pid"]])
            r["score"] += w_subspace * r["in_arc_subspace"]
        res["rows"].sort(key=lambda r: (-r["score"], r["pid"]))
        res["selected"] = _greedy(res["rows"], P, budget) if method == "cosine" else L.b_select(res["rows"], X, budget, b_cfg)
        res["method"] = method + "+subspace score"
        return res
    if method == "cosine":
        return L.run_cosine(P, X, q, budget, pids)
    if method == "A":
        return L.run_a(P, X, q, a_cfg, budget, pids)
    if method == "B":
        return L.run_b(P, X, fr, q, b_cfg, budget, pids)
    if method == "B+direction":
        res = L.run_b(P, X, fr, q, b_cfg, budget, pids)
        T = frame.tangent if frame is not None else np.zeros(X.shape[1])
        for r in res["rows"]:
            r["direction"] = float(np.nan_to_num(X[r["pid"]] @ T))
            r["score"] += w_direction * r["direction"]
        res["rows"].sort(key=lambda r: (-r["score"], r["pid"]))
        res["selected"] = L.b_select(res["rows"], X, budget, b_cfg)
        res["method"] = "B+direction"
        return res
    raise ValueError(method)


def per_turn_memory(turns, question, E, k=8):
    """The old way, for comparison: the thread's turns ranked one by one against the question, top `k`."""
    X = E.embed(turns)
    q = E.embed([question], kind="query")[0]
    return list(np.argsort(-(X @ q))[:k])
