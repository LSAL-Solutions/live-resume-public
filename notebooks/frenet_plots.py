"""Figures for the retrieval lab (022). Each takes the results `frenet_lab` returns and draws on given axes."""

from __future__ import annotations

import matplotlib.pyplot as plt
import numpy as np
from matplotlib.lines import Line2D
from sklearn.decomposition import PCA

from frenet_lab import Budget, coords, short

EDGE_COLOURS = {"temporal": "#2563eb", "same_source": "#94a3b8", "semantic": "#ea580c", "cites": "#16a34a",
                "supports": "#16a34a", "summarizes": "#0d9488", "expands": "#0d9488", "corrects": "#7c3aed",
                "contradicts": "#dc2626", "lineage": "#a16207"}
MODE_COLOURS = {"dense_local": "#15803d", "sparse_anchor_expansion": "#65a30d", "linear_span_scan": "#ca8a04",
                "summary_only": "#a16207", "contradiction_check": "#dc2626", "cold_no_load": "#6b7280", "cold": "#d1d5db",
                "anchor": "#b91c1c", "arc": "#2563eb", "compressed": "#9ca3af", "left": "#e5e7eb"}


def corpus_map(P, X, ax, top=12):
    """Every passage in 2-D (PCA of the embeddings), coloured by document."""
    Z = PCA(2, random_state=0).fit_transform(X)
    docs = [p.doc for p in P]
    counts = {d: docs.count(d) for d in set(docs)}
    order = sorted(counts, key=lambda d: -counts[d])
    cmap = plt.get_cmap("tab20")
    colour = {d: cmap(i % 20) for i, d in enumerate(order)}
    ax.scatter(Z[:, 0], Z[:, 1], s=14, c=[colour[d] for d in docs], alpha=0.85, linewidths=0)
    for d in order:                                   # each document's reading order, faint
        ids = [p.pid for p in P if p.doc == d]
        ax.plot(Z[ids, 0], Z[ids, 1], color=colour[d], lw=0.5, alpha=0.35)
    ax.legend(handles=[Line2D([], [], marker="o", ls="", color=colour[d], label=f"{short(d)} ({counts[d]})") for d in order[:top]],
              fontsize=7, loc="upper left", bbox_to_anchor=(1.01, 1), frameon=False)
    ax.set_title(f"Corpus: {len(P)} passages, {len(counts)} documents (lines join each document's passages in order)", fontsize=10)
    ax.set_xticks([]), ax.set_yticks([])


def _fit(points):
    return PCA(2, random_state=0).fit(points)


def a_graph(P, A, ax, label=8):
    """A's trajectory graph for one query: nodes are candidate passages placed by PCA of their coordinates, edges by kind,
    colour = A's score, ringed = admitted to the context; lines from the admitted nodes are their Euler paths toward
    the query (star). A 2-D shadow of a 256-D flow: bends here are not the curvature A measures."""
    nodes, rows, q = A["nodes"], {r["pid"]: r for r in A["rows"]}, A["q"]
    ids = list(nodes)
    C = np.stack([nodes[i].coord for i in ids])
    paths = [rows[i]["path"] for i in A["selected"]]
    pca = _fit(np.vstack([C, q[None], *paths]))
    pos = dict(zip(ids, pca.transform(C)))
    qz = pca.transform(q[None])[0]
    sel = set(A["selected"])
    for e in A["edges"]:
        if e.src in pos and e.dst in pos:
            hot = e.src in sel or e.dst in sel
            ax.plot(*zip(pos[e.src], pos[e.dst]), color=EDGE_COLOURS.get(e.kind, "#999"), lw=0.6 if hot else 0.3,
                    alpha=0.35 if hot else 0.05, zorder=1)
    scores = np.array([rows[i]["score"] for i in ids])
    sc = ax.scatter(*np.array([pos[i] for i in ids]).T, c=scores, cmap="RdYlGn", s=[18 + P[i].tokens / 12 for i in ids],
                    edgecolors=["black" if i in sel else "none" for i in ids], linewidths=1.4, zorder=3)
    for path in paths:
        z = pca.transform(path)
        ax.plot(z[:, 0], z[:, 1], color="#111827", lw=1, alpha=0.7, zorder=4)
        ax.annotate("", z[-1], z[-2], arrowprops=dict(arrowstyle="->", color="#111827", lw=1), zorder=4)
    ax.scatter(*qz, marker="*", s=320, color="#111827", zorder=5)
    for i in [r["pid"] for r in A["rows"][:label]]:
        ax.annotate(P[i].key, pos[i], fontsize=7, xytext=(4, 3), textcoords="offset points", zorder=6)
    plt.colorbar(sc, ax=ax, fraction=0.03, pad=0.01, label="A score")
    kinds = sorted({e.kind for e in A["edges"]})
    ax.legend(handles=[Line2D([], [], color=EDGE_COLOURS[k], label=f"{k} ({sum(e.kind == k for e in A['edges'])})") for k in kinds]
              + [Line2D([], [], marker="*", ls="", color="#111827", markersize=12, label="query")],
              fontsize=7, loc="lower left", frameon=False)
    ax.set_title(f"A: {len(ids)} candidate nodes, {len(A['edges'])} edges; ringed = admitted, lines = Euler paths", fontsize=10)
    ax.set_xticks([]), ax.set_yticks([])


def a_breakdown(P, A, ax, k=12, budget=Budget()):
    """What makes each of A's top scores: rewards to the right of zero, costs to the left."""
    rows = A["rows"][:k]
    parts = {
        "agreement": [r["agreement"] for r in rows],
        "salience 0.05": [0.05] * len(rows),
        "coherence x0.10": [0.10 * r["coherence"] for r in rows],
        "curvature x0.20": [-0.2 * r["curvature"] for r in rows],
        "distance x0.20": [-0.2 * (1 - r["agreement"]) for r in rows],
        "time jump x0.15": [-0.15 * r["time_jump"] for r in rows],
        "tokens x0.25": [-0.25 * r["tokens"] / budget.tokens for r in rows],
    }
    colours = ["#16a34a", "#86efac", "#22c55e", "#dc2626", "#f97316", "#a855f7", "#64748b"]
    y = np.arange(len(rows))[::-1]
    pos_left, neg_left = np.zeros(len(rows)), np.zeros(len(rows))
    for (name, vals), col in zip(parts.items(), colours):
        vals = np.array(vals)
        left = np.where(vals >= 0, pos_left, neg_left)
        ax.barh(y, vals, left=left, color=col, label=name, height=0.7)
        pos_left += np.where(vals >= 0, vals, 0)
        neg_left += np.where(vals < 0, vals, 0)
    for yy, r in zip(y, rows):
        ax.text(pos_left.max() + 0.02, yy, f"score {r['score']:.3f}  cos {r['cosine']:.3f}  {r['mode']}", va="center", fontsize=7)
    ax.set_yticks(y, [P[r["pid"]].key for r in rows], fontsize=8)
    ax.axvline(0, color="black", lw=0.8)
    ax.legend(fontsize=7, ncol=4, loc="upper center", bbox_to_anchor=(0.5, -0.08), frameon=False)
    ax.set_title("A: what each of the top scores is made of", fontsize=10)


def b_profile(P, fr, doc, ax):
    """B along one document: curvature (how sharply meaning turns) and torsion (how much it twists out of that turn),
    passage by passage, with anchors (curvature peaks), torsion spikes, and the arcs between them."""
    d = fr.per_doc[doc]
    ids = d["ids"]
    n = np.arange(len(ids))
    arcs = fr.arc[ids]
    for a in np.unique(arcs):
        span = n[arcs == a]
        if a % 2:
            ax.axvspan(span.min() - 0.5, span.max() + 0.5, color="#f1f5f9", zorder=0)
    ax.plot(n, d["kappa"], "-o", color="#2563eb", ms=3, label="curvature kappa")
    ax.plot(n, d["tau"], "-", color="#a855f7", lw=1, alpha=0.8, label="torsion tau")
    anc, spk = fr.anchor[ids], fr.spike[ids]
    ax.scatter(n[anc], d["kappa"][anc], s=60, facecolors="none", edgecolors="#b91c1c", lw=1.5, label="anchor", zorder=4)
    ax.scatter(n[spk], d["tau"][spk], marker="x", color="#7c3aed", s=40, label="torsion spike", zorder=4)
    ax.set_xlabel("passage in reading order")
    ax.set_title(f"B: {short(doc)}, {len(ids)} passages, {len(np.unique(arcs))} arcs", fontsize=10)
    ax.legend(fontsize=7, frameon=False)


def b_trajectory_3d(P, X, fr, doc, ax, scale=0.12):
    """The document as a curve (its passages in order) in its own first 3 principal components, with the frame
    (T blue, N orange, B green) drawn at each anchor. Projected: the frame is orthonormal in the full space, not here."""
    ids = fr.per_doc[doc]["ids"]
    Xd = X[ids]
    pca = PCA(3, random_state=0).fit(Xd)
    Z = pca.transform(Xd)
    ax.plot(*Z.T, color="#334155", lw=1)
    ax.scatter(*Z.T, c=np.nan_to_num(fr.kappa[ids]), cmap="viridis", s=18)
    for j, i in enumerate(ids):
        if not fr.anchor[i]:
            continue
        for vec, col in ((fr.T[i], "#2563eb"), (fr.N[i], "#ea580c"), (fr.B[i], "#16a34a")):
            if np.all(np.isfinite(vec)):
                v = pca.components_ @ vec
                v = v / (np.linalg.norm(v) + 1e-9) * scale
                ax.quiver(*Z[j], *v, color=col, lw=1.2)
    ax.set_title(f"B: {short(doc)} as a curve, frames at anchors", fontsize=10)
    ax.set_xticks([]), ax.set_yticks([]), ax.set_zticks([])


def b_graph(P, X, fr, Bres, q, ax, label=8):
    """B for one query: the candidate documents drawn as chains (each document's passages in order), coloured by
    curvature; diamonds are anchors; ringed = admitted, grey ring = compressed; the star is the query."""
    rows = {r["pid"]: r for r in Bres["rows"]}
    docs = list(dict.fromkeys(r["doc"] for r in Bres["rows"][:24]))
    ids = [i for d in docs for i in fr.per_doc[d]["ids"]]
    pca = _fit(np.vstack([X[ids], q[None]]))
    Z = dict(zip(ids, pca.transform(X[ids])))
    for d in docs:
        chain = fr.per_doc[d]["ids"]
        ax.plot(*np.array([Z[i] for i in chain]).T, color="#cbd5e1", lw=0.8, zorder=1)
    k = np.array([np.nan_to_num(fr.kappa[i]) for i in ids])
    sc = ax.scatter(*np.array([Z[i] for i in ids]).T, c=k, cmap="viridis", s=[60 if fr.anchor[i] else 16 for i in ids],
                    marker="o", zorder=2, linewidths=0)
    for i in ids:
        if fr.anchor[i]:
            ax.scatter(*Z[i], marker="D", s=46, facecolors="none", edgecolors="#b91c1c", lw=1, zorder=3)
        r = rows.get(i)
        if r and r["selected"]:
            ax.scatter(*Z[i], s=150, facecolors="none", edgecolors="black", lw=1.6, zorder=4)
        elif r and r["mode"] == "compressed":
            ax.scatter(*Z[i], s=150, facecolors="none", edgecolors="#6b7280", lw=1.2, ls="--", zorder=4)
    ax.scatter(*pca.transform(q[None])[0], marker="*", s=320, color="#111827", zorder=5)
    for r in Bres["rows"][:label]:
        ax.annotate(P[r["pid"]].key, Z[r["pid"]], fontsize=7, xytext=(4, 3), textcoords="offset points", zorder=6)
    plt.colorbar(sc, ax=ax, fraction=0.03, pad=0.01, label="curvature kappa")
    ax.set_title(f"B: {len(docs)} candidate documents as curves; ringed = admitted", fontsize=10)
    ax.set_xticks([]), ax.set_yticks([])


def curvature_vs_curvature(P, A, Bres, ax):
    """A's 'curvature' (how an Euler path toward the query bends) against B's kappa (how the document itself turns),
    for the same passages: two different quantities under one name."""
    from scipy.stats import spearmanr
    a = {r["pid"]: r["curvature"] for r in A["rows"]}
    b = {r["pid"]: r["kappa"] for r in Bres["rows"]}
    ids = [i for i in a if i in b and np.isfinite(b[i])]
    x, y = np.array([a[i] for i in ids]), np.array([b[i] for i in ids])
    ax.scatter(x, y, s=16, color="#334155")
    rho = spearmanr(x, y).statistic if len(ids) > 2 else float("nan")
    ax.set_xlabel("A: Euler-path curvature")
    ax.set_ylabel("B: Frenet curvature kappa")
    ax.set_title(f"Same passages, two 'curvatures' (Spearman {rho:.2f})", fontsize=10)


def score_vs_cosine(A, Bres, ax):
    """How far each method moves away from plain cosine: each point is a candidate."""
    for res, col, name in ((A, "#dc2626", "A score"), (Bres, "#2563eb", "B score")):
        x = np.array([r["cosine"] for r in res["rows"]])
        y = np.array([r["score"] for r in res["rows"]])
        ax.scatter(x, y, s=12, alpha=0.7, color=col, label=name)
    ax.set_xlabel("cosine(query, passage)")
    ax.set_ylabel("method score")
    ax.legend(fontsize=8, frameon=False)
    ax.set_title("Each method's score against cosine", fontsize=10)


def thread_map(Y, topics, ax, title):
    """A thread's turns in 2-D (PCA), coloured by their true topic and joined in order: the conversation's path."""
    Z = PCA(2, random_state=0).fit_transform(Y)
    names = list(dict.fromkeys(topics))
    cmap = plt.get_cmap("tab10")
    colour = {t: cmap(i % 10) for i, t in enumerate(names)}
    ax.plot(Z[:, 0], Z[:, 1], color="#cbd5e1", lw=0.8, zorder=1)
    ax.scatter(Z[:, 0], Z[:, 1], c=[colour[t] for t in topics], s=34, zorder=2)
    for i in range(len(Z)):
        if i == 0 or topics[i] != topics[i - 1]:
            ax.annotate(str(i), Z[i], fontsize=7, xytext=(3, 3), textcoords="offset points")
    ax.legend(handles=[Line2D([], [], marker="o", ls="", color=colour[t], label=t) for t in names], fontsize=7,
              loc="upper left", bbox_to_anchor=(1.01, 1), frameon=False)
    ax.set_title(title, fontsize=10)
    ax.set_xticks([]), ax.set_yticks([])


def thread_timeline(signals, topics, ax, title, top=None):
    """Along a thread: step length (how far each turn jumps from the one before), Frenet curvature and torsion, each
    scaled to 0..1, over the true topics (bands). Dashed lines are the true topic changes."""
    m = len(topics)
    x = np.arange(m)
    start, band = 0, 0
    for i in range(1, m + 1):
        if i == m or topics[i] != topics[start]:
            ax.axvspan(start - 0.5, i - 0.5, color="#f8fafc" if band % 2 == 0 else "#eef2ff", zorder=0)
            ax.text((start + i - 1) / 2, 1.07, topics[start], ha="center", fontsize=7, color="#334155")
            band += 1
            if start:
                ax.axvline(start - 0.5, color="#0f172a", ls="--", lw=0.8, zorder=1)
            start = i
    for key, col, lab in (("step", "#16a34a", "step length (jump from the turn before)"), ("kappa", "#2563eb", "curvature kappa"),
                          ("tau", "#a855f7", "torsion tau")):
        s = np.asarray(signals[key], float)
        lo, hi = np.nanmin(s), np.nanmax(s)
        ax.plot(x, (s - lo) / (hi - lo + 1e-12), "-o", ms=2.5, lw=1.2, color=col, label=lab, zorder=3)
    ax.set_ylim(-0.05, 1.15)
    ax.set_xlim(-0.5, m - 0.5)
    ax.set_xlabel("turn" if top is None else top)
    ax.set_ylabel("scaled 0..1")
    ax.legend(fontsize=7, loc="lower right", frameon=True)
    ax.set_title(title, fontsize=10, pad=18)


def frame_view(frame, true_topics, ax, title, question=""):
    """Step 1 on one conversation: each bar is a turn's jump from the turn before (the last bar, red, is the
    question); bars above the line start a new arc; bands are the arcs the frame found, the yellow one is the arc it
    chose as context; dashed lines are the true topic changes."""
    m = len(frame.turns)
    x = np.arange(m + 1)
    for k, arc in enumerate(frame.arcs):
        col = "#fde68a" if k == frame.chosen else ("#f1f5f9" if k % 2 else "#e2e8f0")
        ax.axvspan(arc[0] - 0.5, arc[-1] + 0.5, color=col, zorder=0)
    step = np.nan_to_num(frame.step)
    ax.bar(x[:-1], step[:-1], color=["#16a34a" if s >= frame.threshold else "#86efac" for s in step[:-1]], width=0.7, zorder=2)
    ax.bar([m], [step[-1]], color="#dc2626", width=0.7, zorder=2)
    ax.axhline(frame.threshold, color="#0f172a", lw=0.8, ls=":", zorder=3)
    for i in range(1, len(true_topics)):
        if i <= m and true_topics[i] != true_topics[i - 1]:
            ax.axvline(i - 0.5, color="#0f172a", ls="--", lw=0.8, zorder=1)
    ax.set_xlim(-0.6, m + 0.6)
    ax.set_xlabel("turn (red: the question)")
    ax.set_ylabel(getattr(frame, "signal_name", "jump from the turn before"))
    a = frame.context
    ax.set_title(f"{title}\nchosen arc: turns {a[0]}–{a[-1]} (yellow) · question {frame.q_step:.2f} vs arc threshold {frame.threshold:.2f}"
                 + (f"\n“{question}”" if question else ""), fontsize=9)


def signals_timeline(signals, topics, ax, title):
    """Any named signals along a thread, each scaled to 0..1, over the true topics (bands); dashed = true changes."""
    m = len(topics)
    start, band = 0, 0
    for i in range(1, m + 1):
        if i == m or topics[i] != topics[start]:
            ax.axvspan(start - 0.5, i - 0.5, color="#f8fafc" if band % 2 == 0 else "#eef2ff", zorder=0)
            ax.text((start + i - 1) / 2, 1.07, topics[start], ha="center", fontsize=7, color="#334155")
            if start:
                ax.axvline(start - 0.5, color="#0f172a", ls="--", lw=0.8, zorder=1)
            start, band = i, band + 1
    colours = ["#16a34a", "#ea580c", "#2563eb", "#a855f7", "#64748b"]
    for (name, s), col in zip(signals.items(), colours):
        s = np.asarray(s, float)
        lo, hi = np.nanmin(s), np.nanmax(s)
        ax.plot(np.arange(m), (s[:m] - lo) / (hi - lo + 1e-12), "-o", ms=2.5, lw=1.2, color=col, label=name, zorder=3)
    ax.set_ylim(-0.05, 1.15)
    ax.set_xlim(-0.5, m - 0.5)
    ax.set_xlabel("turn")
    ax.set_ylabel("scaled 0..1")
    ax.legend(fontsize=7, loc="lower right", frameon=True)
    ax.set_title(title, fontsize=10, pad=18)


def similarity_heatmap(M, labels, ax, title):
    """How alike two stretches of a conversation are as subspaces (mean cosine of their principal angles)."""
    im = ax.imshow(M, cmap="viridis", vmin=0, vmax=1)
    ax.set_xticks(range(len(labels)), labels, rotation=90, fontsize=7)
    ax.set_yticks(range(len(labels)), labels, fontsize=7)
    for i in range(len(labels)):
        for j in range(len(labels)):
            ax.text(j, i, f"{M[i, j]:.2f}", ha="center", va="center", fontsize=6, color="white" if M[i, j] < 0.6 else "black")
    plt.colorbar(im, ax=ax, fraction=0.04, pad=0.02, label="subspace similarity")
    ax.set_title(title, fontsize=10)


def resonance_row(axes, y, f, P, peak, loop, title, ylabel):
    """One conversation, three panels: the observable per exchange; its spectrum with the shuffle test's line (a peak
    above it beats 95% of shuffles); the loop's gain and coherence."""
    ax0, ax1, ax2 = axes
    ax0.plot(np.arange(len(y)), y, "-o", ms=3, color="#334155")
    ax0.set_xlabel("exchange")
    ax0.set_ylabel(ylabel, fontsize=8)
    ax0.set_title(title, fontsize=9)
    ax1.plot(f, P, "-o", ms=3, color="#2563eb")
    ax1.axhline(np.median(P) * peak["null_95"], color="#dc2626", ls="--", lw=1, label="shuffle test 95%")
    k = int(np.argmax(P))
    ax1.annotate(f"period {1 / f[k]:.1f}\np={peak['p_value']:.3f}", (f[k], P[k]), fontsize=7, xytext=(6, -14), textcoords="offset points")
    ax1.set_xlabel("frequency (cycles per exchange)")
    ax1.set_ylabel("power")
    ax1.legend(fontsize=7, frameon=False)
    ax2.plot(loop["f"], loop["gain"], "-o", ms=3, color="#ea580c", label="gain |H|")
    ax2.set_xlabel("frequency")
    ax2.set_ylabel("gain", color="#ea580c")
    tw = ax2.twinx()
    tw.plot(loop["f"], loop["coherence"], "-s", ms=3, color="#16a34a", label="coherence")
    tw.axhline(0.5, color="#16a34a", ls=":", lw=0.8)
    tw.set_ylim(0, 1.02)
    tw.set_ylabel("coherence", color="#16a34a")
    ax2.set_title("the loop: user (PC1) -> response (PC1)", fontsize=9)


def stft_panel(ax, f, t, S, title):
    im = ax.pcolormesh(t, f, S, shading="auto", cmap="magma")
    ax.set_xlabel("exchange (window centre)")
    ax.set_ylabel("cycles per exchange")
    ax.set_title(title, fontsize=9)
    plt.colorbar(im, ax=ax, fraction=0.04, pad=0.02)


def metrics_bars(summary, ax):
    """Grouped bars: the ranking metrics per method (higher is better)."""
    cols = ["hit1", "hit3", "rr", "context_hit"]
    names = {"hit1": "right doc first", "hit3": "right doc in top 3", "rr": "MRR", "context_hit": "right doc in context"}
    methods = list(summary.index)
    w = 0.8 / len(methods)
    colours = {"cosine": "#64748b", "A": "#dc2626", "B": "#2563eb"}
    for k, m in enumerate(methods):
        ax.bar(np.arange(len(cols)) + k * w, summary.loc[m, cols], width=w, label=m, color=colours.get(m, None))
    ax.set_xticks(np.arange(len(cols)) + w * (len(methods) - 1) / 2, [names[c] for c in cols], fontsize=8)
    ax.set_ylim(0, 1.05)
    ax.legend(fontsize=8, frameon=False)
    ax.set_title("Ranking quality over the question set", fontsize=10)
