# markov2 on retailrocket (test)

Generated 2026-12-14 09:47. Every-step evaluation, full-catalogue ranking. Training data: train + valid.

**Model settings:** `beta1=10.0`, `beta2=2.0`, `calibration=isotonic, fitted on a train-only copy's predictions on valid`

## Overall

| Average | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage |
|---|---|---|---|---|---|
| micro (per case) | 0.086 | 0.155 | 0.195 | 0.125 | 1.000 |
| macro (per session) | 0.108 | 0.190 | 0.235 | 0.154 | 1.000 |

26,141 cases in 10,736 sessions. Waste@1/3/5: 0.914 / 0.948 / 0.961. Targets unseen in training: 7.4% (counted as misses).

## By position in session (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| 1st prediction | 10,736 | 0.108 | 0.193 | 0.242 | 0.156 | 1.000 | 0.892 | 0.936 | 0.952 | 0.073 |
| 2+ | 15,405 | 0.071 | 0.128 | 0.162 | 0.103 | 1.000 | 0.929 | 0.957 | 0.968 | 0.074 |

## By visitor (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| new | 15,650 | 0.101 | 0.181 | 0.226 | 0.146 | 1.000 | 0.899 | 0.940 | 0.955 | 0.067 |
| returning | 10,491 | 0.063 | 0.116 | 0.149 | 0.094 | 1.000 | 0.937 | 0.961 | 0.970 | 0.084 |

## By target outcome (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| viewed only | 25,213 | 0.086 | 0.155 | 0.195 | 0.125 | 1.000 | 0.914 | 0.948 | 0.961 | 0.074 |
| added to cart | 577 | 0.090 | 0.153 | 0.192 | 0.127 | 1.000 | 0.910 | 0.949 | 0.962 | 0.059 |
| purchased | 351 | 0.066 | 0.120 | 0.160 | 0.100 | 1.000 | 0.934 | 0.960 | 0.968 | 0.048 |

## Model diagnostics

- answered by markov1: 77.5%
- answered by markov2: 12.5%
- answered by popularity: 10.1%
- order-1 states: 103,808 states, 479,186 transitions, top-5 JSON 3.3 MB
- order-2 states: 320,271 states, 377,792 transitions, top-5 JSON 9.8 MB

## Speculating above a confidence threshold

Render every top-5 candidate whose probability is >= t. Hit rate is over all steps; precision is hits / renders (1 - waste).

**All steps**

| t | speculation rate | renders/case | hit rate | precision |
|---|---|---|---|---|
| 0.05 | 0.499 | 0.797 | 0.094 | 0.118 |
| 0.1 | 0.167 | 0.199 | 0.041 | 0.207 |
| 0.2 | 0.034 | 0.034 | 0.014 | 0.417 |
| 0.3 | 0.019 | 0.019 | 0.010 | 0.508 |
| 0.5 | 0.008 | 0.008 | 0.005 | 0.680 |
| 0.65 | 0.005 | 0.005 | 0.004 | 0.729 |
| 0.8 | 0.001 | 0.001 | 0.001 | 1.000 |

**Steps 2+**

| t | speculation rate | renders/case | hit rate | precision |
|---|---|---|---|---|
| 0.05 | 0.512 | 0.827 | 0.080 | 0.097 |
| 0.1 | 0.222 | 0.272 | 0.049 | 0.178 |
| 0.2 | 0.051 | 0.051 | 0.020 | 0.387 |
| 0.3 | 0.028 | 0.028 | 0.014 | 0.476 |
| 0.5 | 0.011 | 0.011 | 0.007 | 0.637 |
| 0.65 | 0.007 | 0.007 | 0.005 | 0.690 |
| 0.8 | 0.001 | 0.001 | 0.001 | 1.000 |

### Calibration

All top-5 candidates, by predicted probability. Expected calibration error: 0.002.

| Bin | Candidates | Mean predicted | Observed hit rate |
|---|---|---|---|
| [0, 0.05) | 109,881 | 0.022 | 0.024 |
| [0.05, 0.1) | 15,633 | 0.087 | 0.088 |
| [0.1, 0.2) | 4,306 | 0.154 | 0.163 |
| [0.2, 0.3) | 383 | 0.282 | 0.298 |
| [0.3, 0.5) | 302 | 0.442 | 0.394 |
| [0.5, 0.7) | 131 | 0.621 | 0.580 |
| [0.7, 0.9) | 50 | 0.771 | 0.820 |
| [0.9, 1] | 19 | 0.947 | 1.000 |

## Category

Not available: no item → category map for this dataset.
