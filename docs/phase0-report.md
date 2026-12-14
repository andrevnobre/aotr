# Phase 0 report: is next-page navigation predictable enough?

**Decision: stop**, as the pre-registered gate prescribes. Public datasets don't show enough predictability for speculation to pay off.

Date: 2026-12-14. Gate: [decision-gate.md](decision-gate.md), frozen before any model result, with amendment 1. Per-dataset gate tables and full reports: [`research/results/`](../research/results/).

## The question

Given a shopper's session so far, how often can we name the next product page with enough confidence that speculating on it (prefetch, prerender or a server-side render) pays for its wasted guesses?

## What we did

- **Data:** three public e-commerce datasets of product views. RetailRocket was cut into sessions with a 30-minute gap; YOOCHOOSE and Diginetica have native sessions. Consecutive repeats were removed, along with 1-step and over-100-step sessions. Every filter and its effect is in the data cards ([`research/datasets/`](../research/datasets/)).
- **Split:** temporal, by session start. Test = the last 7 days, validation = the 7 days before. Settings were tuned on validation only. Each model was run **once** on test, retrained on train + validation.
- **Evaluation:** a prediction at every step, ranked against the full catalogue. Items never seen in training count as misses.
- **Models:** popularity, first- and second-order Markov chains with smoothed backoff, and Session-kNN.
- **Calibration:** isotonic regression, so a predicted 0.3 means "right 30% of the time". The gate is stated in calibrated probabilities (study notes 03 and 04).
- **Gate metric:** render only candidates whose probability is ≥ t. The gate checks what share of navigations were rendered in advance.

## Results on test

| | RetailRocket | Diginetica | YOOCHOOSE |
|---|---|---|---|
| Chosen model (on validation) | Session-kNN | Session-kNN | Markov2 |
| Hit@1 / Hit@3 / Hit@5 | 0.124 / 0.212 / 0.252 | 0.070 / 0.148 / 0.200 | 0.148 / 0.278 / 0.350 |
| Popularity Hit@3 | 0.002 | 0.002 | 0.003 |
| Calibration error (ECE) | 0.003 | 0.001 | 0.003 |
| **Prefetch:** navigations hit at t = 0.10 | 0.094 | 0.021 | 0.172 |
| **Prerender:** navigations hit at t = 0.50 | 0.000 | 0.000 | 0.006 |
| Steps where the model is ≥ 50% confident | 0% | 0% | 1.1% |
| Category Hit@1 vs "same category as now" | – (no categories) | 0.838 vs 0.875 | 0.771 vs 0.746 |

| Gate | RetailRocket | Diginetica | YOOCHOOSE | Overall |
|---|---|---|---|---|
| 0. Beat popularity | pass | pass | pass | **pass** |
| 1a. Prefetch: ≥ 0.25 at t = 0.10 | fail | fail | fail | **fail** |
| 1b. Prerender: ≥ 0.10 at t = 0.50 | fail | fail | fail | **fail** |
| 2. Server render: top-1, ≥ 0.10 at t = 0.65 | fail | fail | fail | **fail** |
| Pivot, original rule (category Hit@3 ≥ 0.60) | – | pass | pass | not met: RetailRocket has no categories |
| Pivot, amendment 1 (also beat "same category" by 0.05) | – | fail | fail | **fail** |

Outcome row in the gate: *gate 0 passes, 1a fails, pivot fails* → **stop**. The original pivot rule leads to the same answer.

## What we learned

1. **Navigation is predictable, but not confidently.** The models beat popularity by two orders of magnitude, and the next product is in the top 3 about 15–28% of the time. But calibrated confidence rarely goes above 0.3. A system that speculates only when it is likely right gets to do so on very few steps.
2. **Calibration changed the picture.** Uncalibrated Markov looked twice as good at the prefetch threshold (RetailRocket validation: 0.11 vs an honest 0.054). Raw transition frequencies are overconfident about next week, because of unseen items and catalogue drift. Any production speculation needs a calibration step.
3. **It depends a lot on the store.** YOOCHOOSE, with a dense catalogue (49k items, many views each), reaches 0.17 of the 0.25 needed. Diginetica, with a long tail, reaches 0.02. The best model also changes: the cheap Markov table wins on the dense store, and Session-kNN wins on the sparse ones.
4. **Categories are predictable only because shoppers stay in them.** "Same category as the current page" is right 75–88% of the time, and our models don't beat it in a useful way. Prefetching per category would mostly load what is already on screen.
5. **Returning visitors were less predictable than new ones** on RetailRocket (Hit@3 0.162 vs 0.245). This undercuts the assumption that 1:1 personalization helps most with returning visitors. The other datasets can't confirm or refute it: YOOCHOOSE has no user id, and Diginetica has almost none in its test weeks.
6. **Timing is not the problem.** The median time from landing on a product to the next product is about a minute, and only 2–5% of clicks come within 5 s ([timing](../research/results/timing.md)). Speculation started at page load has time to finish. Hit rate is the limit.

## Why this is a lower bound

The datasets log **product views only**, and the models choose from the **whole catalogue**. Real navigation differs in ways that likely make it more predictable:

- **Page types that aren't logged:** listing, search, cart and checkout pages. Some transitions are close to deterministic: product → cart after add-to-cart, cart → checkout.
- **Link structure:** a shopper can only click what is on the page, maybe 20–60 links. Restricting candidates to those links shrinks the problem by orders of magnitude.
- **Signals in the page:** position in a listing, hover and scroll, and the search query.

The public datasets can't measure any of this. The decision above is about what these datasets show, not a claim that predictive speculation can never pay off on a real store.

## Caveats of this report

- Three stores, each in one period (2014–2016). Behaviour and catalogues have changed since.
- The gate's values were judgement calls (study note 04), frozen before results. The real costs `C` and latency gains `L` are still unknown.
- Amendment 1 (the category baseline) was made after seeing validation results and before the Diginetica and YOOCHOOSE test runs. Both versions are reported above.
- YOOCHOOSE was tuned on a 20,000-session sample of validation, for speed. Its test run used the whole test split.
