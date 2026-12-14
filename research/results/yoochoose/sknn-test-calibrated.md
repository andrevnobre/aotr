# sknn on yoochoose (test)

Generated 2026-12-14 11:29. Every-step evaluation, full-catalogue ranking. Training data: train + valid.

**Model settings:** `k=50`, `m=1000`, `weighting=linear`, `calibration=isotonic, fitted on a train-only copy's predictions on valid`

## Overall

| Average | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage |
|---|---|---|---|---|---|
| micro (per case) | 0.128 | 0.255 | 0.329 | 0.200 | 0.963 |
| macro (per session) | 0.165 | 0.305 | 0.380 | 0.243 | 0.962 |

477,975 cases in 150,417 sessions. Waste@1/3/5: 0.867 / 0.911 / 0.931. Targets unseen in training: 8.8% (counted as misses).

## By position in session (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| 1st prediction | 150,417 | 0.169 | 0.303 | 0.377 | 0.245 | 0.947 | 0.821 | 0.893 | 0.920 | 0.056 |
| 2+ | 327,558 | 0.110 | 0.233 | 0.307 | 0.179 | 0.971 | 0.887 | 0.918 | 0.935 | 0.102 |

## By visitor (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| unknown | 477,975 | 0.128 | 0.255 | 0.329 | 0.200 | 0.963 | 0.867 | 0.911 | 0.931 | 0.088 |

## By target outcome (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| viewed only | 458,569 | 0.127 | 0.253 | 0.327 | 0.198 | 0.963 | 0.868 | 0.911 | 0.931 | 0.087 |
| purchased | 19,406 | 0.167 | 0.302 | 0.374 | 0.243 | 0.973 | 0.828 | 0.895 | 0.922 | 0.111 |

## Model diagnostics

- training sessions indexed: 6,605,767
- predictions with no neighbour: 3.7%

## Speculating above a confidence threshold

Render every top-5 candidate whose probability is >= t. Hit rate is over all steps; precision is hits / renders (1 - waste).

**All steps**

| t | speculation rate | renders/case | hit rate | precision |
|---|---|---|---|---|
| 0.05 | 0.939 | 3.375 | 0.299 | 0.088 |
| 0.1 | 0.752 | 1.431 | 0.188 | 0.131 |
| 0.2 | 0.098 | 0.100 | 0.027 | 0.273 |
| 0.3 | 0.056 | 0.057 | 0.018 | 0.318 |
| 0.5 | 0.000 | 0.000 | 0.000 | 1.000 |
| 0.65 | 0.000 | 0.000 | 0.000 | 1.000 |
| 0.8 | 0.000 | 0.000 | 0.000 | 1.000 |

**Steps 2+**

| t | speculation rate | renders/case | hit rate | precision |
|---|---|---|---|---|
| 0.05 | 0.940 | 3.336 | 0.275 | 0.083 |
| 0.1 | 0.766 | 1.577 | 0.179 | 0.114 |
| 0.2 | 0.140 | 0.143 | 0.038 | 0.266 |
| 0.3 | 0.081 | 0.082 | 0.026 | 0.314 |
| 0.5 | 0.000 | 0.000 | 0.000 | 1.000 |
| 0.65 | 0.000 | 0.000 | 0.000 | 1.000 |
| 0.8 | 0.000 | 0.000 | 0.000 | 1.000 |

### Calibration

All top-5 candidates, by predicted probability. Expected calibration error: 0.001.

| Bin | Candidates | Mean predicted | Observed hit rate |
|---|---|---|---|
| [0, 0.05) | 649,916 | 0.021 | 0.022 |
| [0.05, 0.1) | 929,053 | 0.058 | 0.057 |
| [0.1, 0.2) | 636,305 | 0.122 | 0.120 |
| [0.2, 0.3) | 20,852 | 0.220 | 0.214 |
| [0.3, 0.5) | 27,005 | 0.325 | 0.318 |
| [0.9, 1] | 3 | 1.000 | 1.000 |

## Category

Categories ranked by the summed scores of the predicted items (study note 01, option 1). Only cases whose target has a category: 441,434.

| Average | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage |
|---|---|---|---|---|---|
| micro | 0.739 | 0.873 | 0.908 | 0.808 | 0.964 |
| macro | 0.734 | 0.861 | 0.903 | 0.800 | 0.961 |
