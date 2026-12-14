# aotr

**aotr** (ahead-of-time rendering) for e-commerce.

Server-side rendering renders when the request arrives (just-in-time). Static generation renders everything at build time. aotr renders *before the click*: only the pages this shopper is likely to open next.

Learn the navigation graph of a store (`P(next page | current page, session)`), then use it to:

1. **Load ahead the pages a shopper is most likely to open next**: through the app's own prefetch in single-page apps, or the browser's Speculation Rules API in multi-page sites.
2. **Speculatively render the personalized version of those pages**, triggered by the session, cached at the edge with a short TTL.

## Status

- **Phase 0 (stop).** On public e-commerce datasets, with the whole catalogue as candidates, next-page prediction was not good enough for speculation to pay off under the pre-registered gate. See [docs/phase0-report.md](docs/phase0-report.md).
- **Phase 1 (built, running on a pilot store).** The full flow is built: it collects navigation in the browser, predicts among the links actually on the page, prefetches, and measures the gain against a holdout. Whether a model beats the zero-config policy is decided by a new frozen gate, [docs/decision-gate-links.md](docs/decision-gate-links.md), after about six weeks of data.
- **Phase 2 (personalized speculative render):** on hold.

See [PLAN.md](PLAN.md).

## Repository

| Folder | What |
|---|---|
| [`client/`](client) | Browser script (`aotr.js`): collector, prediction, actuator. TypeScript, tested with Vitest/jsdom and a real-Chromium check (`e2e/`) |
| [`server/`](server) | Vercel Functions + Postgres: `/collect`, `/config`, `/next`, `/report`, `/dashboard`, daily training and retention crons. Tests on PGlite |
| [`research/`](research) | Phase 0 in Python: preprocessing, models, evaluation harness, results |
| [`docs/`](docs) | Decision gates, Phase 0 report, [collector](docs/collector.md) and [prediction](docs/prediction.md) docs, prior art |
