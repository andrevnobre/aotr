# Prior art

What already exists close to aotr, checked in December 2026. Each entry says how it was verified. This is a technical survey, not a legal opinion.

## Summary

| Solution | Predicts next page | Browser speculation | Personalized server-side speculation | Open source |
|---|---|---|---|---|
| Speed Kit | Yes, ML on real-user data | Prerender (Speculation Rules) | No: shared shell from its edge, personalized parts merged at navigation | No |
| Cloudflare Speed Brain | Partial | Prefetch | No: serves only cached content, never reaches the origin | No |
| NitroPack Predictive Navigation | Yes, from navigation history (reported) | Prerender / prefetch (reported) | No: personalized pages excluded (reported) | No |
| xSpeed Cache SmartPredict | Yes, URL transitions (reported) | Prefetch (reported) | Not identified | No |
| Guess.js | Yes, Markov model from Google Analytics | Prefetch | No | Yes, unmaintained |
| ForesightJS | No: predicts the click from pointer, keyboard and scroll, not the destination | None itself: calls the app's callback | No | Yes, MIT |
| **aotr** | Yes, per session | Prerender | **Yes** (Phase 2) | Yes |

## Speed Kit

Commercial e-commerce acceleration. **Predictive Preloads** collects navigation data through real-user monitoring, predicts the next page with ML and has the browser prerender it with the Speculation Rules API. Preload requests are served from Speed Kit's edge and never reach the store's servers. It handles personalization by splitting the static frame from the dynamic content: the frame is cached and shared, and the personalized parts are fetched at navigation time.

**Why it matters:** this is the closest commercial product and the main benchmark. aotr's gain over it is limited to the time of the personalized part. That gain only matters where personalization is expensive.

*Verified:* vendor docs and blog (vendor claims, not independent measurements).

- https://speedkit.com/docs/predictive-preloading
- https://www.speedkit.com/blog/predictive-preloads-stop-reacting-to-clicks-and-start-predicting-them

## Cloudflare Speed Brain

Speculative loading built into Cloudflare (2024). Prefetches are served **only from Cloudflare's cache** and never reach the origin; uncached targets get a 503. Pages that run a Worker are skipped. The goal is to avoid amplifying origin load, a deliberate trade-off against personalization.

*Verified:* Cloudflare docs and blog, plus a DebugBear write-up.

- https://developers.cloudflare.com/speed/optimization/content/speed-brain/
- https://blog.cloudflare.com/introducing-speed-brain/
- https://www.debugbear.com/blog/cloudflare-speed-brain

## NitroPack Predictive Navigation

Reported (in a third-party survey) to learn page transitions from the last 28 days, generate per-page speculation rules in three tiers (immediate prerender, hover prerender, hover prefetch), and to exclude personalized pages, cart and checkout.

*Not verified:* no primary source found yet.

## xSpeed Cache SmartPredict

Reported to learn URL transitions from real visitors and inject speculation rules: essentially a first-order Markov model.

*Not verified.*

## Guess.js

Open source (Google, 2018). Builds a navigation model from Google Analytics data and prefetches the likely next page or JS bundle. The closest prior art to aotr Phase 1, but it is no longer maintained.

- https://github.com/guess-js/guess

## ForesightJS

Open source (MIT, about 2.1k stars in December 2026). It predicts intent at interaction time: on desktop from the mouse trajectory, keyboard (Tab) and scroll; on touch devices it falls back to viewport entry and `touchstart`. When intent is predicted it calls a callback registered per element; the app does the loading. Bindings for React, Vue, Angular, Svelte, Solid, Lit and Astro.

**Why it matters:** it answers a different question from aotr. aotr ranks destinations from the store's navigation graph as soon as the page settles, with seconds of head start. ForesightJS confirms which element is about to be clicked, with a few hundred ms of head start. The two are complementary: history picks the candidates, intent confirms them. That lowers waste but gives up head start. On mobile, which is most e-commerce traffic, it adds little to `first-visible`. For multi-page sites, Speculation Rules `eagerness: "moderate"` (prefetch on hover) gives a similar late stage natively; ForesightJS matters more for single-page apps.

*Verified:* repository README. Trajectory method and bundle size not checked.

- https://github.com/spaansba/ForesightJS

## Research and patents

| Year | Item | Idea | Status |
|---|---|---|---|
| 2000 | US6055569 | Prefetch linked pages by predicting user action | Expired |
| 2003 | Dynamic page generation acceleration using component-level caching | Server-side preloading of page components driven by clickstream | Reported, not checked |
| 2010 | Crom (Microsoft Research, NSDI) | Speculative execution of web navigation in the browser | Known paper |
| 2014 | US8744988 (Google) | Predict navigation events in the browser; prerender gated by probability thresholds | Granted |
| 2016 | US 2016/0306895 | Web application acceleration with personalized cache or prerendering | Published application; grant status not checked |
| — | US9769285, US9530099, US11032388 (Google) | Prerendering predicted navigations, managing prerender operations | Granted |

**Takeaway:** predicting navigation and prerendering are not new. Speculating on personalized server-side work is less covered in products, but there are related filings. An Apache-2.0 license does not shield users from third-party patents, so these deserve a closer look before Phase 2 is promoted.

- https://patents.google.com/patent/US6055569
- https://google.com/patents/US8744988
- https://patents.justia.com/patent/20160306895
- https://patents.google.com/patent/US9769285

## Implications for aotr

1. Levels already taken: reactive prefetch, predictive prefetch, predictive browser prerender. None is a differentiator on its own.
2. Competitors avoid personalized speculation for **cost, correctness and side effects**, not for lack of technology: a browser prerender already sends the session's cookies. aotr's job is to make it safe and cheap.
3. The Speculation Rules API is Chromium-only. Server-side speculation also serves Safari and Firefox, a large share of mobile traffic.
4. Open source and platform-independent: no maintained alternative exists.
5. The benchmark to beat is predictive browser prerender (B in the A/B/C test), not plain SSR.
