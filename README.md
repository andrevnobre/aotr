# aotr

**aotr** (ahead-of-time rendering) for e-commerce.

Server-side rendering renders when the request arrives (just-in-time). Static generation renders everything at build time. aotr renders *before the click*: only the pages this shopper is likely to open next.

Learn the navigation graph of a store (`P(next page | current page, session)`), then use it to:

1. **Load ahead the pages a shopper is most likely to open next**: through the app's own prefetch in single-page apps, or the browser's Speculation Rules API in multi-page sites.
2. **Speculatively render the personalized version of those pages**, triggered by the session, cached at the edge with a short TTL.

## Why I'm building this

When you click a product in an online store, the store starts working at that moment: it fetches the page, the data and the code to show it. On a phone connection that wait is often the slowest part of the visit. But most people spend a while on a page before clicking anything, sometimes close to a minute. That's time the browser could use to load the next page, if we knew which one it was going to be.

There's decent evidence that this wait costs money. A Deloitte study commissioned by Google looked at 37 brands and found that shaving 0.1 s off mobile load times across the journey went with 8.4% more conversions on retail sites ([Milliseconds Make Millions](https://web.dev/case-studies/milliseconds-make-millions), 2020). That's a correlation, but A/B tests point the same way. Vodafone improved LCP by 31% and saw 8% more sales ([web.dev](https://web.dev/case-studies/vodafone)). Rakuten 24 reports a 33% higher conversion rate after working on Core Web Vitals ([web.dev](https://web.dev/case-studies/rakuten)). The closest to what aotr does is Ray-Ban: prerendering product pages with the Speculation Rules API cut LCP by about 43%, and conversion on those pages more than doubled ([web.dev](https://web.dev/case-studies/rayban-speculation-rules), 2025). These are vendor-published case studies, so take the exact numbers loosely. Still, the direction is consistent.

Browsers already support this. The Speculation Rules API lets a page ask for likely next pages to be prefetched or prerendered, and single-page apps can do the same through their own data layer. The hard part is the guess. Most tools today load whatever is in the viewport, or whatever the mouse hovers over, or follow rules someone wrote by hand. None of them learn how people actually move through a specific store.

I wanted to know whether learning that pays off. If navigation is predictable enough, a model can load the right page ahead without wasting much. If it isn't, a simple heuristic does just as well and the model is extra cost. So I'm trying to answer that with data instead of opinion. Before each test I write down what result would count as a pass, and I keep the results that didn't go my way. The first round already said no: across a whole catalogue, the public datasets weren't predictable enough. The question now is narrower. If the model only picks among the links that are actually on the page, does it beat the simple heuristic, and do pages show up sooner for real shoppers? That's being measured on a real store, against a control group.

## Status

- **Phase 0 (stop).** On public e-commerce datasets, with the whole catalogue as candidates, next-page prediction was not good enough for speculation to pay off under the pre-registered gate. See [docs/phase0-report.md](docs/phase0-report.md).
- **Phase 1 (built, running on a pilot store).** The full flow is built: it collects navigation in the browser, predicts among the links actually on the page, prefetches, and measures the gain against a holdout. Whether a model beats the zero-config policy is decided by a new frozen gate, [docs/decision-gate-links.md](docs/decision-gate-links.md), after about six weeks of data.
- **Phase 2 (personalized speculative render):** on hold.

See [PLAN.md](PLAN.md).

## Where this could go (untested)

- **Warm the edge, not just the browser.** The same predictions could decide which pages to render and cache at the edge before anyone asks. Cheaper and faster only above a certain hit rate, since every unused render is cost.
- **Personalized pages.** The biggest win would be pages that can't be cached because they're per customer (B2B prices, delivery estimates). Also the hardest: per-session renders, privacy at the edge, invalidation. That's Phase 2, and it waits on the real-store result.
- **Traffic peaks.** Predicting what will be hot in the next hour is easier than predicting one shopper's next click. Pre-rendering and warming those pages before a Black Friday peak looks like a better bet than speculating harder during it, when the origin can least afford a wrong guess.

## Repository

| Folder | What |
|---|---|
| [`client/`](client) | Browser script (`aotr.js`): collector, prediction, actuator. TypeScript, tested with Vitest/jsdom and a real-Chromium check (`e2e/`) |
| [`server/`](server) | Vercel Functions + Postgres: `/collect`, `/config`, `/next`, `/report`, `/dashboard`, daily training and retention crons. Tests on PGlite |
| [`research/`](research) | Phase 0 in Python: preprocessing, models, evaluation harness, results |
| [`docs/`](docs) | Decision gates, Phase 0 report, [collector](docs/collector.md) and [prediction](docs/prediction.md) docs, prior art |
