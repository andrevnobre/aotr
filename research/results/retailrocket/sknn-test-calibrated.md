# sknn on retailrocket (test)

Generated 2026-12-14 09:47. Every-step evaluation, full-catalogue ranking. Training data: train + valid.

**Model settings:** `k=10`, `m=1000`, `weighting=none`, `calibration=isotonic, fitted on a train-only copy's predictions on valid`

## Overall

| Average | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage |
|---|---|---|---|---|---|
| micro (per case) | 0.124 | 0.212 | 0.252 | 0.171 | 0.948 |
| macro (per session) | 0.138 | 0.233 | 0.276 | 0.189 | 0.912 |

26,141 cases in 10,736 sessions. Waste@1/3/5: 0.870 / 0.923 / 0.944. Targets unseen in training: 7.4% (counted as misses).

## By position in session (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| 1st prediction | 10,736 | 0.109 | 0.200 | 0.245 | 0.159 | 0.892 | 0.878 | 0.922 | 0.940 | 0.073 |
| 2+ | 15,405 | 0.134 | 0.220 | 0.257 | 0.180 | 0.987 | 0.864 | 0.924 | 0.946 | 0.074 |

## By visitor (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| new | 15,650 | 0.145 | 0.245 | 0.289 | 0.199 | 0.941 | 0.845 | 0.910 | 0.934 | 0.067 |
| returning | 10,491 | 0.091 | 0.162 | 0.197 | 0.130 | 0.959 | 0.905 | 0.943 | 0.957 | 0.084 |

## By target outcome (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| viewed only | 25,213 | 0.124 | 0.212 | 0.253 | 0.171 | 0.947 | 0.869 | 0.923 | 0.944 | 0.074 |
| added to cart | 577 | 0.123 | 0.215 | 0.246 | 0.171 | 0.972 | 0.873 | 0.925 | 0.947 | 0.059 |
| purchased | 351 | 0.123 | 0.197 | 0.236 | 0.167 | 0.991 | 0.876 | 0.933 | 0.951 | 0.048 |

## Model diagnostics

- training sessions indexed: 250,015
- predictions with no neighbour: 5.2%

## Speculating above a confidence threshold

Render every top-5 candidate whose probability is >= t. Hit rate is over all steps; precision is hits / renders (1 - waste).

**All steps**

| t | speculation rate | renders/case | hit rate | precision |
|---|---|---|---|---|
| 0.05 | 0.711 | 1.372 | 0.163 | 0.119 |
| 0.1 | 0.384 | 0.545 | 0.094 | 0.173 |
| 0.2 | 0.090 | 0.117 | 0.030 | 0.254 |
| 0.3 | 0.043 | 0.053 | 0.017 | 0.326 |
| 0.5 | 0.000 | 0.000 | 0.000 | – |
| 0.65 | 0.000 | 0.000 | 0.000 | – |
| 0.8 | 0.000 | 0.000 | 0.000 | – |

**Steps 2+**

| t | speculation rate | renders/case | hit rate | precision |
|---|---|---|---|---|
| 0.05 | 0.789 | 1.600 | 0.183 | 0.114 |
| 0.1 | 0.534 | 0.801 | 0.130 | 0.163 |
| 0.2 | 0.145 | 0.191 | 0.046 | 0.240 |
| 0.3 | 0.071 | 0.088 | 0.028 | 0.313 |
| 0.5 | 0.000 | 0.000 | 0.000 | – |
| 0.65 | 0.000 | 0.000 | 0.000 | – |
| 0.8 | 0.000 | 0.000 | 0.000 | – |

### Calibration

All top-5 candidates, by predicted probability. Expected calibration error: 0.003.

| Bin | Candidates | Mean predicted | Observed hit rate |
|---|---|---|---|
| [0, 0.05) | 81,332 | 0.027 | 0.029 |
| [0.05, 0.1) | 21,620 | 0.077 | 0.083 |
| [0.1, 0.2) | 11,174 | 0.148 | 0.151 |
| [0.2, 0.3) | 1,665 | 0.233 | 0.193 |
| [0.3, 0.5) | 1,395 | 0.333 | 0.326 |

## Category

Not available: no item → category map for this dataset.
