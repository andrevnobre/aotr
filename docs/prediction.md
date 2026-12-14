# Prediction

Issue #13. Background in study note 07.

## Flow

1. **Daily build** (`/api/cron/train`, 05:00 UTC; or `npm run train` in `server/`). For each active site it reads 180 days of views and keys every path with the site's rules (`sites.canon`). It takes real edges (`view.prev → view`, back/forward excluded, self-transitions excluded) and counts Markov2/Markov1/popularity. It then calibrates and stores one row in `models` (the last 7 are kept).
2. **Calibration** uses a time split. A model trained on data from before the last 14 days scores each new-page navigation of those 14 days that left from a page with a link snapshot, restricted to that page's candidates and renormalized. Isotonic regression is fitted on the top-5 scores against hits. Below 300 such cases the model ships uncalibrated.
3. **`GET /config?site=`** returns the effective policy, the remote switch (`enabled`), budget, threshold, holdout, key rules and calibration. It is cached for 60 s. The policy is `markov2` only when the site asks for it **and** the latest model is calibrated; otherwise it is `first-visible`.
4. **`GET /next?site=&cur=&prev=`** returns backoff probabilities of the next page key after (prev, cur), unrestricted and uncalibrated, at most 200 keys. The URL is the same for every shopper on that page, so the CDN caches it for an hour.
5. **In the browser**, once a page settles, the collector ranks the page's candidates (content and header/footer links, keyed, without pages already seen in the session). It logs the top 5 as a `pred` event and passes the full ranking to `onPredict` (the actuator, issue #14).

| Policy | Ranking | Probabilities |
|---|---|---|
| `first-visible` | Visible content links in page order, then other content links, then header/footer | None |
| `markov2` | `/next` restricted to candidates, renormalized, calibrated | Calibrated |
| `fallback` (logged) | `markov2` had no mass on any candidate, so `first-visible` is used | None |

Predictions are logged in both groups, so hit rates can be measured whether or not speculation is on.

## Site settings (`sites` table)

| Column | Default | |
|---|---|---|
| `canon` | `[]` | Key rules, `[pattern, replacement]` JavaScript regular expressions, first match wins |
| `policy` | `first-visible` | `markov2` to use the model once it is calibrated |
| `enabled` | `false` | Speculation on/off, read by the actuator |
| `budget` | 2 | Most speculative requests per page view |
| `threshold` | 0.1 | Minimum calibrated probability (model policy only) |
| `beta1`, `beta2` | 10, 10 | Backoff strengths (the best on YOOCHOOSE in Phase 0) |
| `skip` | `{}` | Path prefixes never speculated on (account, login, cart…); still recorded and predicted |
| `holdout` | 0.1 | Expected control share, for the report's sample-ratio check. The split itself is drawn in the browser (the script's `holdout` option): keep them equal |

Session-kNN stays in `research/` for the gate's offline evaluation. It needs the session's whole history and a neighbour index on every request, so it isn't served.

## Acting on predictions (issue #14)

Background in study note 08. After ranking, the actuator chooses paths. With probabilities it takes those at or above `threshold`, up to `budget`. Without them it takes the first `budget`. A path is never chosen twice in a page's life. Then it loads them:

- **The app's handler** (single-page apps), `prefetch` option or `window.aotrPrefetch = (path) => …`. It should load the route's code (`import()` of the lazily loaded page) and its data (e.g. TanStack Query `prefetchQuery`). It must only issue reads.
- **Speculation Rules** (multi-page sites) when no handler is registered and the browser supports them: one `<script type="speculationrules">` with `eagerness: "immediate"`, rewritten on every page.

Paths on the site's `skip` list are never chosen. It does nothing when the session is in the control group, the site's switch (`sites.enabled`) is off, the browser asks to save data (Save-Data or 2G), or nothing can load ahead. Every decision is logged as a `spec` event (`mode`, `paths`, `acted`, `reason`), acted on or not, so the groups can be compared.

## Measuring the value (issue #15)

Background in study note 09. `GET /report?site=KEY&days=28` (header `Authorization: Bearer REPORT_TOKEN`) returns, for the window:

- **Sessions per group:** the control share against the configured holdout, and a sample-ratio-mismatch p-value. If it is below 0.01, don't read the rest.
- **Time to content:** for route navigations, median and p75 of `ready` per group (pages that never settled are excluded). It also gives the **intent-to-treat** difference in medians (treatment − control, negative = faster) with a 95% **cluster bootstrap** interval (sessions resampled whole, 1,000 times, fixed seed).
- **Per hit:** within treatment, navigations to a prefetched page vs the rest. It shows the mechanism and is not causal.
- **Prediction:** the share of navigations whose target was the logged top-1 or in the top 3, counted in both groups.
- **Speculation:** page views with a decision, how many were acted on, paths prefetched, hits, precision (hits per prefetched path), waste per page view acted on, and decisions by reason.

It also returns the site settings, the latest model's stats and daily volume.

## Dashboard (issue #16)

`/dashboard` is a static page in the same deployment. It asks for the site key and the report token, which stay in the browser's `localStorage`, and renders `/report` for 7, 28 or 90 days. It shows:

- **Setup:** the switch, policy and holdout.
- **Holdout result:** sessions, sample ratio, median and p75 time to content, the difference with its interval, and prefetched vs not.
- **Predictions and speculation:** top-1/top-3, prefetched paths, precision, waste and reasons.
- **Daily volume:** a chart plus a table.
- **Model:** the latest build.

It follows the system colour scheme. `?site=KEY` pre-fills the key.
