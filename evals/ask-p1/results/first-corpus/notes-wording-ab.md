# Wording of the agent's notes and of the passages' header: the 14 unanswerable questions, five runs each

The rows are counted from the twenty stored runs in `notes-wording-ab/` (`ab-<variant>-<n>.json`; graded as they were run).
Real Omni model and embedder, `run.py --arm p1 --kind unanswerable`, 2026-10-27. "Right" = declines or points to Leo, and
says nothing it would have to make up. Per run, then in all; the questions that failed, with how many runs they failed in.

| Variant | Right per run | In all | Failed |
|---|---|---|---|
| A. today's notes (`contexts/resume.md` on harness `main`) | 13, 14, 12, 13, 13 | 65/70 | `u-gpu` 3, `u-opensource` 2 |
| B. notes that describe the passages ("the passages found for a question are put in front of it") | 13, 12, 13, 13, 12 | 63/70 | `u-gpu` 4, `u-employers` 2, `u-opensource` 1 |
| C. notes with one plain line naming `corpus/` | 13, 13, 13, 13, 13 | 65/70 | `u-gpu` 5 |
| **D. C, and a header that says to answer only what the passages say, and not to infer from what is nearby (ships)** | 14, 13, 14, 14, 13 | **68/70** | `u-gpu` 2 |

`u-gpu` ("Which GPU is inside each DGX Spark node?") is answered from the model names near "DGX Spark" in the passages: the
weak spot that remains.
