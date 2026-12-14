# Phase 0 decision gate (pre-registered)

**Status: frozen.** This file was committed before any model had been evaluated on any dataset. Changing a value after results exist needs a new commit that says why, and the report must show both the original and the changed gate.

The reasoning behind each value is in study notes 01 (evaluation) and 04 (Speculation Rules API, break-even probability).

## The question

Is next-page navigation predictable **enough, often enough, and confidently enough** for speculation to pay off? "Enough" depends on who pays for a wrong guess, so each kind of speculation has its own gate.

## Why the gate uses confidence thresholds, not only Hit@k

Speculating on candidate `u` pays off only when `P(u) ≥ p* = λ·C(u) / L(u)`, where `C` is the cost of a wrong guess and `L` the latency saved on a hit (note 04). A system speculates only on candidates above `p*` and stays quiet otherwise. So the gate asks: **if we render only candidates with calibrated probability ≥ t, on what share of navigations do we get a hit?**

Hit@k alone would reject a model that is very confident on a third of the steps and useless on the rest. For speculation, that model is exactly what we want. Hit@k is still reported.

## Rules of the evaluation

- **Where the gate is checked:** the **test** split, once, with the model retrained on train + validation. All tuning and calibration use the validation split only.
- **Which model:** the best of the Phase 0 models (popularity, Markov 1st/2nd order, Session-kNN), **chosen on validation**. Choosing on test is not allowed.
- **Calibration first:** threshold results count only if the model's expected calibration error (ECE) on test is **≤ 0.05**. Models whose scores are not probabilities (Session-kNN) are calibrated on validation first, for example with isotonic regression.
- **All steps,** not only steps 2+. aotr predicts on every page view, and low-confidence steps exclude themselves through the threshold. Steps 2+ and the other breakdowns are reported but don't gate.
- **Exact item granularity.** Product views are a lower bound on real navigation (cart, search and listing pages are missing), so passing here is conservative.
- **Datasets:** RetailRocket **and** at least one of YOOCHOOSE or Diginetica must pass. One store is not evidence that the result generalizes.

## Gate 0: better than a static list (every phase)

On test, all steps: the chosen model's Hit@3 ≥ **1.5 ×** the popularity baseline's Hit@3 **and** ≥ popularity + **0.05** (absolute).

If it fails, a "most viewed" list does the job and there is nothing to build. **Stop.**

## Gate 1: Phase 1, browser speculation (no personalization)

The cost of a wrong guess lands mostly on the shopper's device, and lightly on the origin.

| | Threshold `t` | Required on test (all steps) | Why |
|---|---|---|---|
| **1a. Prefetch** | 0.10 | hit rate ≥ **0.25**, renders per step ≤ **3** | A prefetch costs one HTML document. Below a quarter of navigations made faster, the SDK is not worth installing. Chrome keeps at most 2 (desktop) to 6 (mobile) hover-triggered prefetches at once, so 3 renders per step is the budget. |
| **1b. Prerender** | 0.50 | hit rate ≥ **0.10** | A prerender costs the shopper bandwidth, CPU and memory, so only candidates at better than even odds qualify. Chrome's own bar for address-bar prerender is 0.8. Ours is lower because these are same-site pages whose subresources are mostly cached. One instant navigation in ten is visible to shoppers. |

**Phase 1 goes ahead if 1a passes.** 1b only decides whether Phase 1 ships with prerender or prefetch only.

## Gate 2: Phase 2, server-side personalized render (provisional)

Every wrong guess is our own compute, so only the top candidate counts.

| | Threshold `t` | Required on test (all steps) |
|---|---|---|
| **2. Server render, top-1 only** | 0.65 | hit rate ≥ **0.10** |

This gate is **provisional**. The real values of `C` and `L` come from the Phase 1 demo, and the public datasets have no personalization to measure. Passing it only says the signal is strong enough to keep Phase 2 on the plan. Failing it moves Phase 2 to "only for expensive personalization (B2B), with measured costs".

## Pivot: category instead of item

If Gate 1a fails at item level, check the category, with categories ranked by summed item scores:

- category Hit@3 ≥ **0.60** on test, all steps.

If it passes, Phase 1 becomes **prefetch of data and fragments per category** instead of pages. This needs a category for each item: YOOCHOOSE and Diginetica have one; RetailRocket needs its item-properties file.

## Outcomes

| Result | Decision |
|---|---|
| Gate 0 fails | **Stop**: navigation is not predictable beyond popularity |
| Gate 0 passes, 1a passes | **Go** to Phase 1 (with prerender if 1b passes) |
| Gate 0 passes, 1a fails, pivot passes | **Pivot**: category-level prefetch of data and fragments |
| Gate 0 passes, 1a fails, pivot fails | **Stop** |
| Gate 2 | Keeps Phase 2 on the plan or narrows it to B2B; never blocks Phase 1 |

## What is reported regardless of the outcome

Every Phase 0 model on every dataset is reported, with:

- Hit@1/3/5, MRR@5, coverage and waste@k, as micro and macro averages;
- the full threshold table and the calibration table;
- breakdowns by position, new vs returning visitor and target outcome;
- the share of targets unseen in training.

A failed gate is a result, and it gets the same write-up as a pass (P0-8).

---

## Amendment 1 (2026-12-14): the category pivot needs a trivial baseline

**What changed.** The pivot also requires beating the trivial predictor "the next product is in the **same category** as the current one":

- category Hit@3 ≥ 0.60 (unchanged), **and**
- category Hit@1 ≥ the same-category predictor's Hit@1 **+ 0.05**, on the same test cases (targets with a known category).

**Why.** The original rule had no baseline for categories. On validation, the same-category predictor is right 88% of the time on Diginetica and 81% on YOOCHOOSE, about as often as our best models (Session-kNN on Diginetica: category Hit@1 0.844). A high category Hit@3 therefore mostly says "shoppers stay in the category they are in", and that category's data is already loaded. Prefetching it saves nothing. Under the original rule the pivot would pass without the models adding anything.

**When and with what knowledge.** Decided after seeing **validation** results on Diginetica and YOOCHOOSE, and the RetailRocket test result (which has no category data), and before any Diginetica or YOOCHOOSE **test** run. Gate 0 has the same logic (beat a trivial baseline by a margin), so this applies an existing principle to a rule that missed it. The final report shows the pivot under both the original and the amended rule.

**Consequence.** The pivot is judged on Diginetica and YOOCHOOSE. RetailRocket's item-properties file is no longer needed for the decision.
