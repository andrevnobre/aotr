# popularity on diginetica (test)

Generated 2026-12-14 11:00. Every-step evaluation, full-catalogue ranking. Training data: train + valid.

**Model settings:** `calibration=isotonic, fitted on a train-only copy's predictions on valid`

## Overall

| Average | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage |
|---|---|---|---|---|---|
| micro (per case) | 0.001 | 0.002 | 0.003 | 0.001 | 1.000 |
| macro (per session) | 0.001 | 0.002 | 0.003 | 0.001 | 1.000 |

65,712 cases in 16,374 sessions. Waste@1/3/5: 0.999 / 0.999 / 0.999. Targets unseen in training: 5.9% (counted as misses).

## By position in session (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| 1st prediction | 16,374 | 0.001 | 0.002 | 0.003 | 0.002 | 1.000 | 0.999 | 0.999 | 0.999 | 0.048 |
| 2+ | 49,338 | 0.001 | 0.002 | 0.002 | 0.001 | 1.000 | 0.999 | 0.999 | 1.000 | 0.063 |

## By visitor (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| new | 1,105 | 0.000 | 0.001 | 0.002 | 0.000 | 1.000 | 1.000 | 1.000 | 1.000 | 0.069 |
| returning | 1,811 | 0.000 | 0.000 | 0.000 | 0.000 | 1.000 | 1.000 | 1.000 | 1.000 | 0.078 |
| unknown | 62,796 | 0.001 | 0.002 | 0.003 | 0.001 | 1.000 | 0.999 | 0.999 | 0.999 | 0.059 |

## By target outcome (micro)

| Slice | Cases | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage | waste@1 | waste@3 | waste@5 | unseen |
|---|---|---|---|---|---|---|---|---|---|---|
| viewed only | 65,153 | 0.001 | 0.002 | 0.003 | 0.001 | 1.000 | 0.999 | 0.999 | 0.999 | 0.060 |
| purchased | 559 | 0.002 | 0.004 | 0.004 | 0.002 | 1.000 | 0.998 | 0.999 | 0.999 | 0.032 |

## Model diagnostics

- items with a probability: 113713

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

All top-5 candidates, by predicted probability. Expected calibration error: 0.000.

| Bin | Candidates | Mean predicted | Observed hit rate |
|---|---|---|---|
| [0, 0.05) | 328,560 | 0.001 | 0.001 |

## Category

Categories ranked by the summed scores of the predicted items (study note 01, option 1). Only cases whose target has a category: 65,712.

| Average | Hit@1 | Hit@3 | Hit@5 | MRR@5 | coverage |
|---|---|---|---|---|---|
| micro | 0.062 | 0.113 | 0.153 | 0.094 | 1.000 |
| macro | 0.057 | 0.116 | 0.155 | 0.093 | 1.000 |
