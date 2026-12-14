# Plan

## Goal

A learning project that aims at **real adoption**: it has to drop into the stacks stores already run and deliver value at each phase. It should not need new infrastructure to work.

## Where aotr fits

Predicting the next page and prerendering it in the browser already exists (Speed Kit, Cloudflare Speed Brain, Guess.js; see [docs/prior-art.md](docs/prior-art.md)). Those tools deliberately avoid speculating on **personalized** pages, for three reasons: cost (wasted renders), correctness (session state changes after the speculative render) and side effects (analytics, state-changing requests).

aotr's opportunity is to **make personalized speculation safe and cheap**: a cost-aware scheduler, invalidation when session state changes, and no duplicated work between browser and server. It also covers browsers without the Speculation Rules API (Safari, Firefox) by speculating on the server. Being open source and platform-independent is a differentiator in itself.

## Phases

| Phase | Outcome | Adoptable on its own? |
|---|---|---|
| 0. Validate | Do we know how predictable next-page navigation is, and at what granularity? | No, it's research |
| 1. End-to-end flow | Collector, storage, prediction, prefetch actuator and holdout measurement, running on a pilot store. No personalization. | **Yes** |
| 2. Personalized speculative render | Session-triggered render of predicted pages, cached at the edge with a short TTL | Yes, on top of 1 |

---

## Phase 0: Validate predictability

**Question:** given a session's history, how often is the next page among our top-k predictions?

### Datasets

| Dataset | Has sessions? | Notes |
|---|---|---|
| RetailRocket | No, only `visitorid` and timestamps | Sessionize with a 30-minute inactivity gap. Includes view, add-to-cart and transaction events. |
| YOOCHOOSE (RecSys Challenge 2015) | Yes | Clicks and buys, with item category |
| Diginetica (CIKM Cup 2016) | Yes | Product views and search queries |

**Known limitation:** these datasets log *product* events, not full page navigation (PLP, search, cart, home). Item-level predictability is a **lower bound** for the real problem. The datasets also lack the link structure of each page, while a real shopper can only click what is on screen. Both caveats go in the report.

### Evaluation design

- **Temporal split:** by session start; the last 7 days are test and the 7 before them validation (for tuning). No random split, to avoid leakage.
- **Granularity:** exact item, item category and event type, each evaluated separately.
- **Metrics:** Hit@1/3/5 and MRR. **Waste ratio** is the share of speculative renders never used. **Coverage** is the share of steps where the model produces any prediction. Every metric is reported by position in the session (1st step vs later) and by returning vs new visitor.
- **Time to next click:** the distribution of time between a page view and the next one, per step. It tells us whether a speculative render can finish before the click (see study note 04). The datasets have timestamps, so this costs little.
- **Models**, from simplest to strongest:
  1. Global popularity (floor)
  2. 1st-order Markov (item → item)
  3. 2nd-order Markov with backoff to 1st-order
  4. Session-kNN (a strong, well-documented baseline in session-based recommendation)

### Decision gate (pre-registered, frozen)

Frozen in [docs/decision-gate.md](docs/decision-gate.md) before any model results. In short: each kind of speculation has its own gate, derived from cost vs benefit (study notes 01 and 04). A candidate is worth rendering only above a break-even probability, so the gates are on **the share of navigations hit when rendering only candidates above a confidence threshold**, with calibrated models, on all steps:

- **Gate 0 (always):** Hit@3 ≥ 1.5× popularity and ≥ popularity + 0.05. Otherwise stop.
- **Gate 1a, prefetch:** t = 0.10, hit rate ≥ 0.25 with ≤ 3 renders per step. Passing means go to Phase 1.
- **Gate 1b, prerender:** t = 0.50, hit rate ≥ 0.10. Decides whether Phase 1 ships prerender.
- **Gate 2, server render (provisional):** top-1, t = 0.65, hit rate ≥ 0.10.
- **Pivot:** if 1a fails at item level, category Hit@3 ≥ 0.60 **and** category Hit@1 ≥ the "same category as the current page" predictor + 0.05 (amendment 1) means category-level prefetch of data and fragments.

RetailRocket and at least one of YOOCHOOSE or Diginetica must pass.

### Tasks

- [x] P0-1: Python env (uv), dataset download scripts, data card per dataset
- [x] P0-2: Sessionization and preprocessing (RetailRocket first), train/test split
- [x] P0-3: Evaluation harness (metrics, breakdowns, report output)
- [x] P0-4: Freeze decision-gate thresholds (commit before any model results)
- [x] P0-5: Baselines: popularity, Markov 1st/2nd order
- [x] P0-6: Session-kNN
- [ ] P0-7: Repeat on YOOCHOOSE and Diginetica
- [x] P0-9: Time-to-next-click distribution per dataset
- [x] P0-8: Write-up: results, caveats, go/pivot/stop decision

---

**Phase 0 result (2026-12-14): stop.** Gate 0 passed on all three datasets; gates 1a, 1b and 2 and the category pivot failed. Full write-up in [docs/phase0-report.md](docs/phase0-report.md). Phase 2 below is kept for reference and is on hold; Phase 1 was rescoped (see below).

**Next question (frozen 2026-12-14):** does prediction restricted to the links actually on the page beat zero-config baselines and reach the prefetch gate in a real store? Pre-registered in [docs/decision-gate-links.md](docs/decision-gate-links.md); data collection started the same day, result after about 6 weeks.

## Phase 1: End-to-end flow on a pilot store

**Strategy (2026-12-14):** build the whole flow first, on one real store we control, then chase volume and data. The flow measures its own value from day one with a holdout group, so the extra volume produces evidence, not just training data. The [links gate](docs/decision-gate-links.md) stays frozen and no longer blocks building. It now answers a narrower question: does a model beat the zero-config policy? If not, the product ships with the simple policy.

The pilot store is a single-page app, so the first actuator is data prefetch. Speculation Rules for multi-page sites come after.

Each slice runs on the pilot store before the next one starts.

- [x] P1-1: **Collector.** A small generic JS snippet: page views, links on the page (visible and header/footer), clicks and timings, sent to aotr's own endpoint, no third-party analytics. No personal data; the session id is random and rotates.
- [x] P1-2: **Ingestion and storage.** An endpoint plus Postgres, one site key per store, anonymous sessions, retention limit.
- [x] P1-3: **Prediction.** Start with the no-model policy (first visible link) so the flow works end to end. Then Markov2 restricted to links on the page, retrained and calibrated by a daily job, served as CDN-cached next-page probabilities (`/next`); the browser restricts, renormalizes and calibrates. Session-kNN stays offline, for the gate.
- [x] P1-4: **Actuator.** For single-page apps: prefetch route data and the route's JS chunk for candidates above the threshold. For multi-page sites (later): `<script type="speculationrules">`. Budget: at most N requests per page view, only score ≥ t, and a remote switch to turn it off without a deploy.
- [x] P1-5: **Measurement with a holdout.** For example, 10% of sessions get no speculation. Per navigation: hit or waste, and time until the content shows. The value is the difference between the groups.
- [x] P1-6: **Dashboard.** Hit rate, waste, time saved and volume per store.

**Status (2026-12-14):** all six slices built and deployed (`server/` on Vercel with Neon, `client/` served as `/aotr.js`). The pilot store runs the collector and its prefetch handler since 2026-12-14. Speculation is still switched off (`sites.enabled = false`): next steps are to switch it on with the 10% holdout, and to move to `markov2` once the daily build has 300 calibration cases. See [docs/collector.md](docs/collector.md) and [docs/prediction.md](docs/prediction.md).

After the pilot: package the snippet and adapters for other stores, then go after installs.

Candidate for the next round, not during the pilot's holdout (it would change the treatment): **a late intent stage.** Prefetch the top pick right away when the model is confident, and let an intent signal confirm the other candidates just before the click: ForesightJS on single-page apps, Speculation Rules `eagerness: "moderate"` on multi-page sites. Run it as a separate arm, so the gain from history and the gain from intent can be told apart. Expect it to help mostly on desktop. See [prior art](docs/prior-art.md#foresightjs).

Prior art to study: Speed Kit's predictive preloading, Guess.js, quicklink, instant.page, ForesightJS.

## Phase 2: Personalized speculative render (on hold)

The core is a **cost-aware speculation scheduler**, not the prediction model. For each candidate page `u` in session `s` it weighs:

```
score(u, s) = P(u | s) × L(u, s) − λ × C(u, s)
```

where `P` is the probability of the click, `L` the latency saved if it happens, `C` the cost of rendering it and `λ` how much we care about cost. It also needs the time left before the likely click, how long the content stays valid, and deduplication with what the browser already prerenders.

- On a page view, take the top-k predicted pages for *this* session above the threshold and render them in the background
- Page split: static shell, precomputed personalized fragments, and volatile data (price and stock fetched live)
- Edge cache with a short TTL, plus invalidation
- Segment vs 1:1 personalization boundary, and anonymous visitors
- Cost model: renders per session vs hits
- **Correctness:** invalidate speculative results when session state changes (cart, login, address); never speculate on state-changing requests; keep analytics clean
- **Server-side path for Safari/Firefox:** the result is waiting at the edge when the click arrives, without the Speculation Rules API
- **Where it pays most:** expensive personalization, such as B2B contract pricing, commercial terms, delivery estimates and regional stock. Measure how heavy the personalized part is before investing; if it is small, prerendering a shared shell (what Speed Kit does) captures most of the gain
- **Evaluation:** A/B/C test. A = plain SSR, B = predictive browser prerender (what competitors do), C = aotr. aotr must beat B, not only A
- **Patents:** related filings exist (see prior art). Check them before promoting Phase 2

---

## Decisions

- **Name:** aotr, short for "ahead-of-time rendering", by analogy with AOT vs JIT compilation.
- **License:** Apache-2.0. It is permissive, which helps adoption, and includes a patent grant.
- **Workflow:** study notes first (outside the repo, in English, in `~/study-notes/aotr/`), then Claude implements. For now commits go straight to `main`; small PRs may come back later.

## Open decisions

- **Language split:** Python for Phase 0 research; TypeScript for the Phase 1+ SDK and adapters.
