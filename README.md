# aotr

**aotr** (ahead-of-time rendering) for e-commerce.

Server-side rendering renders when the request arrives (just-in-time). Static generation renders everything at build time. aotr renders *before the click*: only the pages this shopper is likely to open next.

Learn the navigation graph of a store (`P(next page | current page, session)`), then use it to:

1. **Prerender the pages a shopper is most likely to open next**, via the browser's Speculation Rules API.
2. **Speculatively render the personalized version of those pages**, triggered by the session, cached at the edge with a short TTL.

Status: **Phase 0 finished: stop.** Next-page navigation on public e-commerce datasets is not predictable enough for speculation to pay off under the pre-registered gate. See [docs/phase0-report.md](docs/phase0-report.md). Phases 1 and 2 are on hold.

See [PLAN.md](PLAN.md).
