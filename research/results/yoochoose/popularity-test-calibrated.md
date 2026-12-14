# popularity on yoochoose (test)

Generated 2026-12-14 11:01. Every-step evaluation, full-catalogue ranking. Training data: train + valid.

**Model settings:** `calibration=isotonic, fitted on a train-only copy's predictions on valid`

## Overall

| Average | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage |
|---|---|---|---|---|---|
| micro (per case) | 0.001 | 0.003 | 0.004 | 0.002 | 1.000 |
| macro (per session) | 0.001 | 0.004 | 0.004 | 0.002 | 1.000 |

477,975 cases in 150,417 sessions. Waste@1/3/5: 0.999 / 0.999 / 0.999. Targets unseen in training: 8.8% (counted as misses).

## By position in session (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| 1st prediction | 150,417 | 0.001 | 0.004 | 0.004 | 0.002 | 1.000 | 0.999 | 0.999 | 0.999 | 0.056 |
| 2+ | 327,558 | 0.001 | 0.003 | 0.003 | 0.002 | 1.000 | 0.999 | 0.999 | 0.999 | 0.102 |

## By visitor (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| unknown | 477,975 | 0.001 | 0.003 | 0.004 | 0.002 | 1.000 | 0.999 | 0.999 | 0.999 | 0.088 |

## By target outcome (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| viewed only | 458,569 | 0.001 | 0.003 | 0.004 | 0.002 | 1.000 | 0.999 | 0.999 | 0.999 | 0.087 |
| purchased | 19,406 | 0.001 | 0.004 | 0.004 | 0.002 | 1.000 | 0.999 | 0.999 | 0.999 | 0.111 |

## Model diagnostics

- items with a probability: 47182

## Speculating above a confidence threshold

Render every top-5 candidate whose probability is >= t. Hit rate is over all steps; precision is hits / renders (1 - waste).

**All steps**

| t | speculation rate | renders/case | hit rate | precision |
|---|---|---|---|---|
| 0.05 | 0.000 | 0.000 | 0.000 | – |
| 0.1 | 0.000 | 0.000 | 0.000 | – |
| 0.2 | 0.000 | 0.000 | 0.000 | – |
| 0.3 | 0.000 | 0.000 | 0.000 | – |
| 0.5 | 0.000 | 0.000 | 0.000 | – |
| 0.65 | 0.000 | 0.000 | 0.000 | – |
| 0.8 | 0.000 | 0.000 | 0.000 | – |

**Steps 2+**

| t | speculation rate | renders/case | hit rate | precision |
|---|---|---|---|---|
| 0.05 | 0.000 | 0.000 | 0.000 | – |
| 0.1 | 0.000 | 0.000 | 0.000 | – |
| 0.2 | 0.000 | 0.000 | 0.000 | – |
| 0.3 | 0.000 | 0.000 | 0.000 | – |
| 0.5 | 0.000 | 0.000 | 0.000 | – |
| 0.65 | 0.000 | 0.000 | 0.000 | – |
| 0.8 | 0.000 | 0.000 | 0.000 | – |

### Calibration

All top-5 candidates, by predicted probability. Expected calibration error: 0.001.

| Bin | Candidates | Mean predicted | Observed hit rate |
|---|---|---|---|
| [0, 0.05) | 2,389,875 | 0.001 | 0.001 |

## Category

Categories ranked by the summed scores of the predicted items (study note 01, option 1). Only cases whose target has a category: 441,434.

| Average | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage |
|---|---|---|---|---|---|
| micro | 0.285 | 0.665 | 0.802 | 0.489 | 1.000 |
| macro | 0.263 | 0.659 | 0.804 | 0.473 | 1.000 |
