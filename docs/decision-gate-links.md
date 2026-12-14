# Decision gate: navigation with on-page candidates (pre-registered)

**Status: frozen** when committed, before any page-links data has been collected. Changing a value after data exists needs a new commit that says why, and the report must show both versions, as in [decision-gate.md](decision-gate.md).

## The question

Phase 0 stopped: with the whole catalogue as candidates, product-level prediction on public datasets never reached the prefetch gate, and learning curves show that more traffic alone doesn't fix it ([phase0-report.md](phase0-report.md), [curves](../research/results/curves.md)). What was missing is information per prediction. This gate asks:

> In a real store, if the model only chooses among the links **actually on the page**, and only **new pages** count, does it reach the prefetch gate, and does it beat what a zero-config tool can do without a model?

## Data

- **Source:** page views and a `page_links` event per page view (internal links on the page, which ones were visible, and the header/footer links), from a real store's analytics export. No personal data.
- **Training:** every page view before the test period, **including history from before link capture**. Models learn transitions; only test cases need links.
- **Validation:** the first 2 full weeks after link capture starts. Used for tuning and calibration only.
- **Test:** the following weeks, evaluated **once**. At least **4 weeks and 300 sessions** with at least one eligible case (below). If 4 weeks are not enough, collection continues in whole weeks until the minimum is reached. Weeks are counted, never results.
- **Sessionization, deduplication and filters:** as in Phase 0. Page identity is the path without trailing slugs.

## Test cases

A case is a navigation from page A to page B in a test session, where A has a `page_links` event. **Eligible** cases have a B the session has **not** seen before. Revisits are excluded from the gate: in a single-page app the page and its data are usually still cached, so speculation gains nothing. Revisits are reported separately.

- **Candidates:** the union of A's content links and header/footer links, minus pages already seen in the session.
- **Off-list targets:** if B is not among the candidates (typed URL, search submit, a menu that opens on click), the case still counts, as a miss. Their share is reported.

## Models and baselines

- **Models:** Markov2 and Session-kNN from Phase 0, with scores restricted to the candidates and renormalized, then calibrated (isotonic, fitted on validation).
- **Baseline V, first visible:** rank the visible content links in page order, then the rest in page order, then header/footer links. This approximates what viewport/hover tools do without a model.
- **Baseline P, popular among candidates:** rank candidates by how often they were a navigation target in training.
- **Calibration of the baselines:** calibrated on validation the same way, so they get a fair threshold comparison.

## Gates (on test, eligible cases)

| Gate | Rule |
|---|---|
| Calibration | ECE ≤ 0.05 for the chosen model |
| A. Beat the baselines | The chosen model's Hit@3 ≥ the best baseline's Hit@3 + **0.05**, **and** its hit rate at t = 0.10 ≥ the best baseline's + **0.05** |
| B. Prefetch | t = 0.10: hit rate ≥ **0.25**, with ≤ **3** renders per page view (unchanged from Phase 0) |
| C. Prerender-class | t = 0.50: hit rate ≥ **0.10** (unchanged) |

- **The chosen model** is the best of Markov2 and Session-kNN on validation, by hit rate at t = 0.10.
- **The values** are the ones frozen for Phase 0, deliberately unchanged. The cost of a wrong guess in a single-page app (a JSON fetch) may justify a lower threshold, but only once that cost is **measured**. Changing the threshold needs an amendment committed before the test run.

## Outcomes

| Result | Decision |
|---|---|
| A and B pass | **Reopen Phase 1**, scoped to on-page candidates (data prefetch for single-page apps, document prefetch for multi-page sites) |
| B passes, A fails | **No model needed**: the zero-config baseline captures the gain. aotr has nothing to add |
| B fails | **The stop stands**, with real-store evidence |
| C | Decides prerender-class speculation only; never blocks Phase 1 |

## Reported regardless of the outcome

- every model and baseline: Hit@1/3/5, MRR@5, hit rate and precision per threshold, calibration;
- the share of navigations that are revisits, and of eligible targets that were off-list;
- breakdowns by page type of A and B;
- the time to next click on the real store.
