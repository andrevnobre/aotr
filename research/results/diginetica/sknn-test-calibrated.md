# sknn on diginetica (test)

Generated 2026-12-14 11:01. Every-step evaluation, full-catalogue ranking. Training data: train + valid.

**Model settings:** `k=20`, `m=1000`, `weighting=linear`, `calibration=isotonic, fitted on a train-only copy's predictions on valid`

## Overall

| Average | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage |
|---|---|---|---|---|---|
| micro (per case) | 0.070 | 0.148 | 0.200 | 0.115 | 0.992 |
| macro (per session) | 0.074 | 0.156 | 0.208 | 0.121 | 0.985 |

65,712 cases in 16,374 sessions. Waste@1/3/5: 0.930 / 0.950 / 0.960. Targets unseen in training: 5.9% (counted as misses).

## By position in session (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| 1st prediction | 16,374 | 0.064 | 0.143 | 0.192 | 0.109 | 0.974 | 0.935 | 0.951 | 0.960 | 0.048 |
| 2+ | 49,338 | 0.072 | 0.150 | 0.203 | 0.117 | 0.998 | 0.928 | 0.950 | 0.959 | 0.063 |

## By visitor (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| new | 1,105 | 0.072 | 0.137 | 0.193 | 0.113 | 0.990 | 0.927 | 0.954 | 0.961 | 0.069 |
| returning | 1,811 | 0.066 | 0.133 | 0.188 | 0.107 | 0.996 | 0.934 | 0.955 | 0.962 | 0.078 |
| unknown | 62,796 | 0.070 | 0.149 | 0.200 | 0.116 | 0.992 | 0.930 | 0.950 | 0.959 | 0.059 |

## By target outcome (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| viewed only | 65,153 | 0.069 | 0.147 | 0.198 | 0.114 | 0.992 | 0.931 | 0.951 | 0.960 | 0.060 |
| purchased | 559 | 0.218 | 0.358 | 0.422 | 0.294 | 0.991 | 0.780 | 0.880 | 0.915 | 0.032 |

## Model diagnostics

- training sessions indexed: 193,161
- predictions with no neighbour: 0.8%

## Speculating above a confidence threshold

Render every top-5 candidate whose probability is >= t. Hit rate is over all steps; precision is hits / renders (1 - waste).

**All steps**

| t | speculation rate | renders/case | hit rate | precision |
|---|---|---|---|---|
| 0.05 | 0.646 | 1.148 | 0.086 | 0.075 |
| 0.1 | 0.146 | 0.178 | 0.021 | 0.116 |
| 0.2 | 0.009 | 0.009 | 0.002 | 0.229 |
| 0.3 | 0.000 | 0.000 | 0.000 | – |
| 0.5 | 0.000 | 0.000 | 0.000 | – |
| 0.65 | 0.000 | 0.000 | 0.000 | – |
| 0.8 | 0.000 | 0.000 | 0.000 | – |

**Steps 2+**

| t | speculation rate | renders/case | hit rate | precision |
|---|---|---|---|---|
| 0.05 | 0.661 | 1.156 | 0.087 | 0.075 |
| 0.1 | 0.170 | 0.211 | 0.024 | 0.113 |
| 0.2 | 0.012 | 0.012 | 0.003 | 0.229 |
| 0.3 | 0.000 | 0.000 | 0.000 | – |
| 0.5 | 0.000 | 0.000 | 0.000 | – |
| 0.65 | 0.000 | 0.000 | 0.000 | – |
| 0.8 | 0.000 | 0.000 | 0.000 | – |

### Calibration

All top-5 candidates, by predicted probability. Expected calibration error: 0.001.

| Bin | Candidates | Mean predicted | Observed hit rate |
|---|---|---|---|
| [0, 0.05) | 249,631 | 0.030 | 0.030 |
| [0.05, 0.1) | 63,755 | 0.067 | 0.067 |
| [0.1, 0.2) | 11,079 | 0.126 | 0.110 |
| [0.2, 0.3) | 608 | 0.241 | 0.229 |

## Category

Categories ranked by the summed scores of the predicted items (study note 01, option 1). Only cases whose target has a category: 65,712.

| Average | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage |
|---|---|---|---|---|---|
| micro | 0.838 | 0.888 | 0.896 | 0.863 | 0.992 |
| macro | 0.828 | 0.870 | 0.877 | 0.849 | 0.985 |
