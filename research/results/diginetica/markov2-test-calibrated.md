# markov2 on diginetica (test)

Generated 2026-12-14 11:00. Every-step evaluation, full-catalogue ranking. Training data: train + valid.

**Model settings:** `beta1=20.0`, `beta2=5.0`, `calibration=isotonic, fitted on a train-only copy's predictions on valid`

## Overall

| Average | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage |
|---|---|---|---|---|---|
| micro (per case) | 0.047 | 0.106 | 0.147 | 0.082 | 1.000 |
| macro (per session) | 0.054 | 0.120 | 0.164 | 0.092 | 1.000 |

65,712 cases in 16,374 sessions. Waste@1/3/5: 0.953 / 0.965 / 0.971. Targets unseen in training: 5.9% (counted as misses).

## By position in session (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| 1st prediction | 16,374 | 0.065 | 0.139 | 0.188 | 0.108 | 1.000 | 0.935 | 0.954 | 0.962 | 0.048 |
| 2+ | 49,338 | 0.041 | 0.095 | 0.133 | 0.073 | 1.000 | 0.959 | 0.968 | 0.973 | 0.063 |

## By visitor (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| new | 1,105 | 0.052 | 0.100 | 0.146 | 0.083 | 1.000 | 0.948 | 0.967 | 0.971 | 0.069 |
| returning | 1,811 | 0.047 | 0.100 | 0.135 | 0.078 | 1.000 | 0.953 | 0.967 | 0.973 | 0.078 |
| unknown | 62,796 | 0.047 | 0.106 | 0.147 | 0.082 | 1.000 | 0.953 | 0.965 | 0.971 | 0.059 |

## By target outcome (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| viewed only | 65,153 | 0.047 | 0.106 | 0.146 | 0.081 | 1.000 | 0.953 | 0.965 | 0.971 | 0.060 |
| purchased | 559 | 0.077 | 0.163 | 0.213 | 0.124 | 1.000 | 0.923 | 0.946 | 0.957 | 0.032 |

## Model diagnostics

- answered by markov1: 73.3%
- answered by markov2: 20.6%
- answered by popularity: 6.1%
- order-1 states: 105,832 states, 600,688 transitions, top-5 JSON 3.3 MB
- order-2 states: 469,600 states, 578,030 transitions, top-5 JSON 13.6 MB

## Speculating above a confidence threshold

Render every top-5 candidate whose probability is >= t. Hit rate is over all steps; precision is hits / renders (1 - waste).

**All steps**

| t | speculation rate | renders/case | hit rate | precision |
|---|---|---|---|---|
| 0.05 | 0.510 | 0.929 | 0.057 | 0.061 |
| 0.1 | 0.050 | 0.053 | 0.006 | 0.118 |
| 0.2 | 0.001 | 0.001 | 0.000 | 0.472 |
| 0.3 | 0.001 | 0.001 | 0.000 | 0.472 |
| 0.5 | 0.000 | 0.000 | 0.000 | 0.333 |
| 0.65 | 0.000 | 0.000 | 0.000 | 0.333 |
| 0.8 | 0.000 | 0.000 | 0.000 | 0.333 |

**Steps 2+**

| t | speculation rate | renders/case | hit rate | precision |
|---|---|---|---|---|
| 0.05 | 0.516 | 0.986 | 0.053 | 0.054 |
| 0.1 | 0.065 | 0.068 | 0.008 | 0.114 |
| 0.2 | 0.001 | 0.001 | 0.000 | 0.472 |
| 0.3 | 0.001 | 0.001 | 0.000 | 0.472 |
| 0.5 | 0.000 | 0.000 | 0.000 | 0.333 |
| 0.65 | 0.000 | 0.000 | 0.000 | 0.333 |
| 0.8 | 0.000 | 0.000 | 0.000 | 0.333 |

### Calibration

All top-5 candidates, by predicted probability. Expected calibration error: 0.000.

| Bin | Candidates | Mean predicted | Observed hit rate |
|---|---|---|---|
| [0, 0.05) | 267,541 | 0.022 | 0.022 |
| [0.05, 0.1) | 57,563 | 0.057 | 0.058 |
| [0.1, 0.2) | 3,420 | 0.123 | 0.115 |
| [0.3, 0.5) | 33 | 0.333 | 0.485 |
| [0.9, 1] | 3 | 1.000 | 0.333 |

## Category

Categories ranked by the summed scores of the predicted items (study note 01, option 1). Only cases whose target has a category: 65,712.

| Average | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage |
|---|---|---|---|---|---|
| micro | 0.811 | 0.837 | 0.844 | 0.824 | 1.000 |
| macro | 0.807 | 0.834 | 0.842 | 0.821 | 1.000 |
