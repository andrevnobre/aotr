# Collector

The browser half of the data flow (issue #11). It records how shoppers move between pages, and what they could have clicked, and sends it to the ingestion endpoint (issue #12). Code in [`client/`](../client). Background in study note 05.

## Install

Plain script tag:

```html
<script src="https://…/aotr.js" defer
        data-site="SITE_KEY"
        data-endpoint="https://…/collect"
        data-exclude="/admin,/api"
        data-keep-query="category"></script>
```

From an app bundle:

```ts
import { createCollector } from "@aotr/client";

const aotr = createCollector({ site: "SITE_KEY", endpoint: "https://…/collect", exclude: ["/admin"] });
```

| Option | Default | |
|---|---|---|
| `site` | required | Site key |
| `endpoint` | required | Ingestion URL |
| `exclude` | `[]` | Path prefixes never recorded, as pages or as links |
| `keepQuery` | `[]` | Query parameters that define a page. All others, and hashes, are dropped |
| `holdout` | `0.1` | Share of sessions in the control group. Drawn in the browser when the session starts; keep it equal to the site's `holdout` in the database, which the report uses as the expected share |
| `autoTrack` | `true` | Detect route changes by wrapping `history.pushState`/`replaceState` and `popstate`. Turn off and call `view()` from the router instead |
| `quietMs`, `maxMs` | 1000, 8000 | A page has settled after `quietMs` without DOM changes, or after `maxMs`. A page with no link at all is not settled by silence alone (a lazy route still loading): it waits for content or for `maxMs` |
| `predict` | `true` | Rank each settled page's links and log a `pred` event ([prediction.md](prediction.md)) |
| `speculate` | `true` | Act on the ranking, subject to the site's switch, the holdout and the skip list |
| `prefetch` | `window.aotrPrefetch` | The app's handler that loads a path ahead (single-page apps); without one, Speculation Rules |
| `configUrl`, `nextUrl` | endpoint with `/config`, `/next` | Where the site config and the model live |

Cards that navigate by script, without an `<a>`, need `data-nav-target="/path"` on the clickable element. Otherwise they are invisible to the collector.

The script is about 9 KB, 3.8 KB gzipped (collector, prediction and actuator).

## Sessions and groups

A random session id in `localStorage`, rotated after 30 minutes without activity (the Phase 0 rule). Tabs of the same site share it. The group (`treatment` or `control`) is drawn when the session starts and kept with it. No cookies, no visitor id, no IP, no query strings unless listed.

## Wire format (v1)

`POST {endpoint}`, body as `text/plain` (no CORS preflight) containing JSON:

```json
{ "v": 1, "site": "SITE_KEY", "sid": "…", "grp": "treatment", "sv": "202612171036", "sent": 1765737600000, "events": [ … ] }
```

`sv` is the script build (UTC time of the build, set by `build.mjs`), stored with each view. It tells data from an old cached script apart from the current one; scripts built before 2026-12-17 don't send it (`null`).

Every event has `t` (type), `pid` (page-view id) and `ts` (epoch ms).

| `t` | Fields | When |
|---|---|---|
| `view` | `path`, `prev` (page-view id the shopper came from, or null), `kind` (`load`, `route`, `back`) | A page view starts |
| `links` | `links` (content links in DOM order, deduplicated, ≤ 150), `visible` (subset in the viewport), `chrome` (header/footer/nav links, ≤ 80), `total` | The page has settled |
| `ready` | `ms` (from the click, or the start of the document, to the last DOM change before settling), `capped` | Same time as `links` |
| `click` | `to`, `idx` (position in `links`, −1 if not there), `chrome`, `visible`, `newTab` | The shopper follows a link |
| `pred` | `policy` (`markov2`, `first-visible`, `fallback`), `top` (up to 5 paths), `probs` (calibrated, empty without a model) | After `links`, when prediction is on |
| `spec` | `mode` (`handler`, `rules`, `none`), `paths` (chosen), `acted`, `reason` (`ok`, `control`, `off`, `save-data`, `no-handler`, `none-eligible`) | After `pred`, when speculation is on; logged in both groups |

`prev` follows real edges, including new tabs: a click that opens a new tab leaves a short-lived hand-off in `localStorage`, and the new tab's first view picks it up. A full page load without a hand-off links to the last view of the same session.

If the shopper leaves before a page settles, that page has a `view` but no `links` or `ready`.

Batches are sent every 5 s, after 20 events, and when the page becomes hidden (`sendBeacon`, falling back to `fetch` with `keepalive`). A batch is split to stay under 48 KB.

## Tests

`npm test` (jsdom: paths, snapshot, sessions, the full flow with fake timers) and `node e2e/run.mjs` after `npm run build` (real Chromium, a minimal SPA, beacons received by a local server).

## Ingestion (issue #12)

Code in [`server/`](../server): Vercel Functions plus Postgres (Neon). Background in study note 06.

- `POST /collect` validates the batch, checks that the site exists and is active and that the request's `Origin` is on the site's allowlist, and writes everything in one statement. It answers `204` with no body, `400` for a bad envelope, `403` for an unknown site or origin. Single bad events are dropped and logged.
- **Duplicates:** `views`, `links` and `readies` are keyed by page-view id and `clicks` by page view, target and time. A batch delivered twice changes nothing.
- **Time:** `ts` is the shopper's clock and `received` the server's. Calendar windows (gate weeks, retention) use `received`.
- **Tables:** `sites`, `views`, `links`, `readies`, `clicks`, `preds` and `specs` (plus `models`, see [prediction.md](prediction.md)), in [`server/db/schema.sql`](../server/db/schema.sql). There are no IPs, user agents or cookies.
- **Retention:** a daily cron deletes rows received more than 180 days ago (`RETENTION_DAYS`).
- **The script** is built from `client/` and served at `/aotr.js` (cached for 5 minutes).

```sh
cd server
DATABASE_URL=… npm run db:migrate                                  # apply the schema (idempotent)
DATABASE_URL=… npm run site:add -- <key> "<name>" https://shop.example 0.1
npm test                                                            # PGlite, no database needed
```
