# foresight (working name)

Predictive, personalized prerendering for e-commerce.

Learn the navigation graph of a store (`P(next page | current page, session)`), then use it to:

1. **Prerender the pages a shopper is most likely to open next**, via the browser's Speculation Rules API.
2. **Speculatively render the personalized version of those pages**, triggered by the session, cached at the edge with a short TTL.

Status: **Phase 0: validating predictability on public datasets.** Nothing here is usable yet.

See [PLAN.md](PLAN.md).
