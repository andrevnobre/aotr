# RetailRocket: decision gate on test

Single test run, 2026-12-14, with settings chosen on validation (docs/decision-gate.md). Models retrained on train + valid; calibration fitted on a train-only copy's predictions on validation. Full reports in this folder.

**Chosen model** (best gate-1a hit rate on calibrated validation): Session-kNN, `k=10, m=1000, weighting=none`.

| Gate | Rule | Result on test | Verdict |
|---|---|---|---|
| Calibration | ECE ≤ 0.05 | 0.003 | ok |
| 0. Beat popularity | Hit@3 ≥ 1.5 × popularity and ≥ popularity + 0.05 | 0.212 vs 0.002 | **pass** |
| 1a. Prefetch | t = 0.10: hit rate ≥ 0.25, ≤ 3 renders/step | 0.094, 0.55 renders/step | **fail** |
| 1b. Prerender | t = 0.50: hit rate ≥ 0.10 | 0.000 | **fail** |
| 2. Server render (provisional) | top-1, t = 0.65: hit rate ≥ 0.10 | 0.000 | **fail** |
| Pivot: category | category Hit@3 ≥ 0.60 | not available (no item categories downloaded) | – |

Markov2 (`beta1=10, beta2=2`) for reference: Hit@3 0.155, hit rate at t = 0.10 of 0.041, at t = 0.50 of 0.005.

**RetailRocket verdict at item level: gate 1a fails.** Per the gate, this dataset alone does not decide: the overall decision needs YOOCHOOSE or Diginetica too, and the category pivot (#7, #8).
