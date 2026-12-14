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
| 1. Predictive prerender | Collector, transition model and Speculation Rules emitter. No personalization. | **Yes** |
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

### Decision gate (pre-registered, to be confirmed before results)

There is no single threshold. Each phase has its own gate, derived from **cost vs benefit**, because a wasted speculative render costs very different things in each phase. Even a perfect top-3 model wastes at least 2/3 of renders. At Hit@3 = 0.35, about 88% are wasted.

- **Phase 1 gate (browser prerender):** the cost lands mostly on the shopper's browser (bandwidth, CPU) and lightly on the origin. This tolerates more waste, so the bar is lower.
- **Phase 2 gate (server-side personalized render):** every wasted render is our compute. This needs a higher bar, or a smaller k (top-1).
- **Always:** the model must beat global popularity by a minimum margin, otherwise a static "most viewed" list does the job.
- **Pivot option:** if the exact item is unpredictable but the category is, we prefetch data/fragments per category instead of full pages.

Values are derived from study notes 01 and 04 and frozen in a commit (#4) **before** any model results. Initial reference values, not yet binding: exact-item Hit@3 ≥ 0.35 on steps 2+, category Hit@3 ≥ 0.6.

### Tasks

- [x] P0-1: Python env (uv), dataset download scripts, data card per dataset
- [x] P0-2: Sessionization and preprocessing (RetailRocket first), train/test split
- [x] P0-3: Evaluation harness (metrics, breakdowns, report output)
- [ ] P0-4: Freeze decision-gate thresholds (commit before any model results)
- [ ] P0-5: Baselines: popularity, Markov 1st/2nd order
- [ ] P0-6: Session-kNN
- [ ] P0-7: Repeat on YOOCHOOSE and Diginetica
- [ ] P0-9: Time-to-next-click distribution per dataset
- [ ] P0-8: Write-up: results, caveats, go/pivot/stop decision

---

## Phase 1: Predictive prerender (no personalization)

Rough scope, to be detailed after the Phase 0 gate:

- Event collector: a tiny client script plus an ingestion endpoint, privacy-first (no PII, aggregate transitions)
- Model build: a transition graph exported as a compact artifact (JSON or binary), refreshed on a schedule
- Emitter: generates `<script type="speculationrules">` for the current page, with a probability threshold and eagerness settings
- Adapters: Next.js first, then plain HTML/JS
- Demo store and public benchmark: hit rate, latency saved (LCP/INP), wasted prerenders
- Prior art to study first: Speed Kit's predictive preloading, Guess.js

## Phase 2: Personalized speculative render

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
