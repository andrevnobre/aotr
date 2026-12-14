# YOOCHOOSE: decision gate on test

Single test run, 2026-12-14, settings chosen on validation (tuned on a fixed sample of 20,000 validation sessions; the test run uses the whole test split). Models retrained on train + valid; calibration fitted on a train-only copy's predictions on the full validation split. Full reports in this folder.

**Chosen model** (best gate-1a hit rate on calibrated validation): Markov2, `beta1=10, beta2=10`.

| Gate | Rule | Result on test | Verdict |
|---|---|---|---|
| Calibration | ECE ≤ 0.05 | 0.003 | ok |
| 0. Beat popularity | Hit@3 ≥ 1.5 × popularity and ≥ popularity + 0.05 | 0.278 vs 0.003 | **pass** |
| 1a. Prefetch | t = 0.10: hit rate ≥ 0.25, ≤ 3 renders/step | 0.172, 0.94 renders/step | **fail** |
| 1b. Prerender | t = 0.50: hit rate ≥ 0.10 | 0.006 | **fail** |
| 2. Server render (provisional) | top-1, t = 0.65: hit rate ≥ 0.10 | 0.003 | **fail** |
| Pivot, original rule | category Hit@3 ≥ 0.60 | 0.886 | pass |
| Pivot, amendment 1 | also category Hit@1 ≥ same-category Hit@1 + 0.05 | 0.771 vs 0.746 + 0.05 | **fail** (+0.025 over the trivial predictor) |

Session-kNN (`k=50, m=1000, weighting=linear`) for reference: Hit@3 0.255, hit rate at t = 0.10 of **0.188**, slightly above the chosen Markov2 on test (it was slightly below on validation, 0.193 vs 0.204). It does not change the verdict.

Only 12 categories (the click context's real categories); 81% of items have one.

**YOOCHOOSE verdict: gate 1a fails (0.17 of 0.25), the closest of the three datasets. The category pivot fails under amendment 1.**
