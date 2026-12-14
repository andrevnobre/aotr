# markov2 on yoochoose (test)

Generated 2026-12-14 11:08. Every-step evaluation, full-catalogue ranking. Training data: train + valid.

**Model settings:** `beta1=10.0`, `beta2=10.0`, `calibration=isotonic, fitted on a train-only copy's predictions on valid`

## Overall

| Average | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage |
|---|---|---|---|---|---|
| micro (per case) | 0.148 | 0.278 | 0.350 | 0.220 | 1.000 |
| macro (per session) | 0.161 | 0.300 | 0.378 | 0.239 | 1.000 |

477,975 cases in 150,417 sessions. Waste@1/3/5: 0.852 / 0.907 / 0.930. Targets unseen in training: 8.8% (counted as misses).

## By position in session (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| 1st prediction | 150,417 | 0.156 | 0.295 | 0.375 | 0.234 | 1.000 | 0.844 | 0.902 | 0.925 | 0.056 |
| 2+ | 327,558 | 0.144 | 0.269 | 0.338 | 0.214 | 1.000 | 0.856 | 0.910 | 0.932 | 0.102 |

## By visitor (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| unknown | 477,975 | 0.148 | 0.278 | 0.350 | 0.220 | 1.000 | 0.852 | 0.907 | 0.930 | 0.088 |

## By target outcome (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| viewed only | 458,569 | 0.147 | 0.277 | 0.349 | 0.220 | 1.000 | 0.853 | 0.908 | 0.930 | 0.087 |
| purchased | 19,406 | 0.164 | 0.292 | 0.363 | 0.236 | 1.000 | 0.836 | 0.903 | 0.927 | 0.111 |

## Model diagnostics

- answered by markov1: 44.1%
- answered by markov2: 47.3%
- answered by popularity: 8.6%
- order-1 states: 47,576 states, 3,615,949 transitions, top-5 JSON 2.8 MB
- order-2 states: 2,728,967 states, 7,371,552 transitions, top-5 JSON 128.8 MB

## Speculating above a confidence threshold

Render every top-5 candidate whose probability is >= t. Hit rate is over all steps; precision is hits / renders (1 - waste).

**All steps**

| t | speculation rate | renders/case | hit rate | precision |
|---|---|---|---|---|
| 0.05 | 0.860 | 2.205 | 0.265 | 0.120 |
| 0.1 | 0.641 | 0.937 | 0.172 | 0.183 |
| 0.2 | 0.197 | 0.203 | 0.064 | 0.315 |
| 0.3 | 0.071 | 0.071 | 0.028 | 0.392 |
| 0.5 | 0.011 | 0.011 | 0.006 | 0.562 |
| 0.65 | 0.005 | 0.005 | 0.003 | 0.618 |
| 0.8 | 0.000 | 0.000 | 0.000 | 0.893 |

**Steps 2+**

| t | speculation rate | renders/case | hit rate | precision |
|---|---|---|---|---|
| 0.05 | 0.854 | 2.289 | 0.265 | 0.116 |
| 0.1 | 0.648 | 0.974 | 0.175 | 0.180 |
| 0.2 | 0.213 | 0.221 | 0.070 | 0.315 |
| 0.3 | 0.084 | 0.085 | 0.034 | 0.400 |
| 0.5 | 0.015 | 0.015 | 0.008 | 0.554 |
| 0.65 | 0.006 | 0.006 | 0.004 | 0.612 |
| 0.8 | 0.000 | 0.000 | 0.000 | 0.833 |

### Calibration

All top-5 candidates, by predicted probability. Expected calibration error: 0.003.

| Bin | Candidates | Mean predicted | Observed hit rate |
|---|---|---|---|
| [0, 0.05) | 1,336,157 | 0.033 | 0.030 |
| [0.05, 0.1) | 605,929 | 0.075 | 0.073 |
| [0.1, 0.2) | 350,606 | 0.144 | 0.147 |
| [0.2, 0.3) | 63,169 | 0.250 | 0.273 |
| [0.3, 0.5) | 28,709 | 0.383 | 0.361 |
| [0.5, 0.7) | 5,277 | 0.567 | 0.560 |
| [0.7, 0.9) | 15 | 0.856 | 0.867 |
| [0.9, 1] | 13 | 1.000 | 0.923 |

## Category

Categories ranked by the summed scores of the predicted items (study note 01, option 1). Only cases whose target has a category: 441,434.

| Average | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage |
|---|---|---|---|---|---|
| micro | 0.771 | 0.886 | 0.923 | 0.831 | 1.000 |
| macro | 0.754 | 0.887 | 0.933 | 0.824 | 1.000 |
