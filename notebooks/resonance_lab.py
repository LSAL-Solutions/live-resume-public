"""Conversation resonance (lab 022, §12): a conversation is a closed loop (user message u_t -> response r_t -> the
user reacts), so its per-turn observables have a spectrum, and the loop has a transfer function.

* One scalar per exchange (the response is a vector; it has to be projected): length, responsiveness cos(r_t, u_t),
  consistency cos(r_t, r_{t-1}), position on the conversation's main direction (PC1), and for RAG the share of the
  context from the document the session keeps returning to.
* Turn index (uniform): detrend + Hann + DFT -> PSD; dominant frequency f*, peak-to-median ratio, spectral centroid,
  entropy, flatness. A shuffle test says whether the peak beats the same values in random order (short sessions make
  peaks easy to find by chance).
* Wall-clock stamps (irregular): Lomb-Scargle.
* The loop: Welch-averaged cross-spectrum -> gain |H(w)| = |S_uy / S_uu|, coherence |S_uy|^2 / (S_uu S_yy), phase.
* Non-stationarity: STFT (windowed PSD).
"""

from __future__ import annotations

import numpy as np
from scipy import signal as sps


def _filled(y):
    y = np.asarray(y, float).copy()
    bad = ~np.isfinite(y)
    if bad.all():
        return np.zeros_like(y)
    if bad.any():
        idx = np.arange(len(y))
        y[bad] = np.interp(idx[bad], idx[~bad], y[~bad])
    return y


def psd(y):
    """Detrended, Hann-windowed periodogram over turn index; frequencies in cycles per turn, DC dropped."""
    y = sps.detrend(_filled(y), type="linear")
    Y = np.fft.rfft(y * np.hanning(len(y)))
    f = np.fft.rfftfreq(len(y), d=1.0)
    return f[1:], (np.abs(Y) ** 2)[1:]


def spectrum_metrics(f, P):
    k = int(np.argmax(P))
    p = P / max(float(P.sum()), 1e-15)
    return dict(f_peak=float(f[k]), period_turns=float(1 / f[k]) if f[k] > 0 else np.inf,
                peak_to_median=float(P[k] / max(float(np.median(P)), 1e-15)),
                centroid=float((f * p).sum()), entropy=float(-(p * np.log(p + 1e-15)).sum() / np.log(len(p))),
                flatness=float(np.exp(np.mean(np.log(P + 1e-15))) / max(float(P.mean()), 1e-15)))


def peak_test(y, n=2000, seed=0):
    """The observed peak-to-median ratio against the same values shuffled `n` times: p-value and the null's 95th
    percentile. A resonance is a peak the shuffles rarely reach."""
    rng = np.random.default_rng(seed)
    y = _filled(y)
    obs = spectrum_metrics(*psd(y))["peak_to_median"]
    null = np.array([spectrum_metrics(*psd(rng.permutation(y)))["peak_to_median"] for _ in range(n)])
    return dict(peak_to_median=obs, null_95=float(np.quantile(null, 0.95)), p_value=float((1 + (null >= obs).sum()) / (n + 1)))


def lomb(t, y, freqs):
    """Lomb-Scargle periodogram for irregular times `t` (any unit); `freqs` in cycles per that unit."""
    y = _filled(y)
    return sps.lombscargle(np.asarray(t, float), y - y.mean(), 2 * np.pi * np.asarray(freqs, float), normalize=True)


def transfer(u, y, nperseg=None):
    """Welch-averaged closed-loop estimate from input u to output y: gain |H|, coherence, phase (radians)."""
    u, y = sps.detrend(_filled(u)), sps.detrend(_filled(y))
    nperseg = nperseg or max(4, min(8, len(u) // 2))
    kw = dict(fs=1.0, window="hann", nperseg=nperseg, noverlap=nperseg // 2, detrend="linear")
    f, Suu = sps.welch(u, **kw)
    _, Syy = sps.welch(y, **kw)
    _, Suy = sps.csd(u, y, **kw)
    H = Suy / np.maximum(Suu, 1e-15)
    coh = np.abs(Suy) ** 2 / np.maximum(Suu * Syy, 1e-30)
    return dict(f=f[1:], gain=np.abs(H)[1:], coherence=coh[1:], phase=np.angle(H)[1:], Suu=Suu[1:], Syy=Syy[1:])


def stft_power(y, nperseg=8):
    f, t, Z = sps.stft(sps.detrend(_filled(y)), fs=1.0, window="hann", nperseg=nperseg, noverlap=nperseg - 1)
    return f, t, np.abs(Z) ** 2


def observables(U, R, texts):
    """One scalar per exchange from user-message embeddings U, response embeddings R and response texts:
    the observables the note lists that need no model call. Also the loop's input/output pair on a shared PC1."""
    T = len(U)
    resp = np.einsum("ij,ij->i", R, U)
    cons = np.r_[np.nan, np.einsum("ij,ij->i", R[1:], R[:-1])]
    both = np.vstack([U, R])
    mu = both.mean(0)
    pc1 = np.linalg.svd(both - mu, full_matrices=False)[2][0]
    rc = R - R.mean(0)
    pc_r = np.linalg.svd(rc, full_matrices=False)[2][0]
    return {"length (tokens)": np.array([max(1, len(t) // 4) for t in texts], float),
            "responsiveness cos(r,u)": resp,
            "consistency cos(r,r_prev)": cons,
            "main mode (PC1 of responses)": rc @ pc_r,
            "_u_pc1": (U - mu) @ pc1, "_y_pc1": (R - mu) @ pc1, "_T": T}


def input_peaks_at(u, f_peak, ratio=3.0):
    """Does the input (the user's side) also peak at f_peak? Its PSD there against its own median."""
    f, P = psd(u)
    return float(np.interp(f_peak, f, P) / max(float(np.median(P)), 1e-15)) >= ratio


FAILURES = ("oscillation, model-driven", "decoupled")


def user_side_series(U, how):
    """The visitor's side of the loop, measured from their message embeddings U (no labels): 'pc1' (position on the
    main direction of their messages), 'first' (similarity to their first message), 'cluster' (which of two groups
    k-means puts each message in)."""
    if how == "pc1":
        Uc = U - U.mean(0)
        return Uc @ np.linalg.svd(Uc, full_matrices=False)[2][0]
    if how == "first":
        return U @ U[0]
    if how == "cluster":
        from sklearn.cluster import KMeans
        return KMeans(2, n_init=10, random_state=0).fit_predict(U).astype(float)
    raise ValueError(how)


def retrieval_verdict(u, y, n=2000):
    """The monitor's call on one session: u = the visitor's side, y = the retrieval observable. Flagged when the
    regime is a failure: an oscillation the visitor didn't drive, or retrieval decoupled from the visitor."""
    f, P = psd(y)
    m = spectrum_metrics(f, P)
    pk = peak_test(y, n=n)
    loop = transfer(u, y)
    reg, coh = regime(pk, loop, m["f_peak"], u=u)
    return dict(regime=reg, flagged=reg in FAILURES, period=m["period_turns"], p=pk["p_value"], coherence_at_peak=coh,
                mean_coherence=float(np.mean(loop["coherence"])), user_peaks=input_peaks_at(u, m["f_peak"]))


def regime(peak, loop, f_peak, u=None, coh_cut=0.5, decoupled_cut=0.3):
    """The note's regimes, as a rough call, with its feedback confound resolved where possible:
    decoupled (low coherence everywhere: the model ignores the user); a peak the shuffles rarely reach is
    'resonant (loop)' with coherence there, else an oscillation driven by whichever side peaks: the user (the input
    peaks too) or the model (only the output does); no such peak is stable / damped."""
    coh_at = float(np.interp(f_peak, loop["f"], loop["coherence"]))
    if peak["p_value"] < 0.05:                              # a real peak: say who drives it
        user_peaks = u is not None and input_peaks_at(u, f_peak)
        if coh_at >= coh_cut:
            return ("resonant (loop): carries the user's own rhythm" if user_peaks else "resonant (loop): the loop amplifies"), coh_at
        return ("oscillation, user-driven" if user_peaks else "oscillation, model-driven"), coh_at
    # no peak: decoupled only if the user's side varies (a constant input leaves coherence undefined, not low)
    input_varies = u is None or float(np.std(_filled(u))) > 1e-9
    if input_varies and float(np.mean(loop["coherence"])) < decoupled_cut:
        return "decoupled", coh_at
    return "stable / damped", coh_at
