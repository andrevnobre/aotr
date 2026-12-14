# Diginetica: decision gate on test

Single test run, 2026-12-14, settings chosen on validation. Models retrained on train + valid; calibration fitted on a train-only copy's predictions on validation. Full reports in this folder.

**Chosen model** (best gate-1a hit rate on calibrated validation): Session-kNN, `k=20, m=1000, weighting=linear`.

| Gate | Rule | Result on test | Verdict |
|---|---|---|---|
| Calibration | ECE ≤ 0.05 | 0.001 | ok |
| 0. Beat popularity | Hit@3 ≥ 1.5 × popularity and ≥ popularity + 0.05 | 0.148 vs 0.002 | **pass** |
| 1a. Prefetch | t = 0.10: hit rate ≥ 0.25, ≤ 3 renders/step | 0.021, 0.18 renders/step | **fail** |
| 1b. Prerender | t = 0.50: hit rate ≥ 0.10 | 0.000 | **fail** |
| 2. Server render (provisional) | top-1, t = 0.65: hit rate ≥ 0.10 | 0.000 | **fail** |
| Pivot, original rule | category Hit@3 ≥ 0.60 | 0.888 | pass |
| Pivot, amendment 1 | also category Hit@1 ≥ same-category Hit@1 + 0.05 | 0.838 vs 0.875 + 0.05 | **fail** (below the trivial predictor) |

Markov2 (`beta1=20, beta2=5`) for reference: Hit@3 0.106, hit rate at t = 0.10 of 0.006; category Hit@1 0.811.

**Diginetica verdict: gate 1a fails, and the category pivot fails under amendment 1**: the model predicts the category less well than "same category as the current page".
