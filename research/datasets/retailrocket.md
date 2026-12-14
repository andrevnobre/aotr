# Data card: RetailRocket

| | |
|---|---|
| Source | Kaggle `retailrocket/ecommerce-dataset` (published by RetailRocket) |
| License | CC BY-NC-SA 4.0. Research use only; never redistributed by aotr |
| Files used | `events.csv`, `category_tree.csv` |
| Period | 2015-05-03 → 2015-09-18 (≈4.5 months) |

## Fields (`events.csv`)

`timestamp` (Unix ms), `visitorid`, `event` (`view` / `addtocart` / `transaction`), `itemid`, `transactionid` (only for transactions).

## Raw statistics

| Metric | Value |
|---|---|
| Events | 2,756,101 |
| Visitors | 1,407,580 |
| Items | 235,061 |
| Event mix | 2,664,312 view · 69,332 add-to-cart · 22,457 transaction |
| Events per visitor | mean 1.96, p50 1, p90 3, p99 13, max 7,757 |
| Visitors with a single event | **71.2%** |
| Consecutive duplicate events | 15.0% |
| Events per item | mean 11.7, p50 3, p90 25, p99 143 |
| Items with < 5 events | 61.3% |
| Share of events on top 1% of items | 22.9% |

## Quirks

- **No session id.** Only `visitorid`; we sessionize with a 30-minute gap (see Preprocessing below).
- **Mostly one-event visitors.** 71% of visitors have a single event, so they produce no transition at all. Expect heavy filtering and low coverage.
- **Very long tail.** 61% of items have fewer than 5 events: the sparsity problem from note 02 at full strength.
- **Category is not in `events.csv`.** It lives in `item_properties_part*.csv` (≈900 MB, property `categoryid`, time-stamped). Not downloaded yet; needed for the category breakdown.
- **Timezone.** The data starts and ends at 03:00 UTC, which suggests the store's day boundary was UTC+3. Day-based splits should use UTC consistently.
- **Outliers.** One visitor has 7,757 events, likely a bot or crawler. Capped in preprocessing (sessions over 100 steps).

## Preprocessing (#2)

Run with `uv run python -m aotr_research.preprocess retailrocket`. It writes `data/processed/retailrocket/{train,valid,test}.parquet` and `preprocess.md` (the log below). One row per step: `session, visitor, step, ts, item, added_to_cart, purchased, returning`.

### Choices

| Choice | Why |
|---|---|
| **Sessions: 30-minute inactivity gap**, over all event types | Web-analytics convention, used by the papers we compare with (study note 01). Add-to-cart and transaction count as activity, so they keep a session alive. |
| **A step is a product view.** Add-to-cart and transaction become flags (`added_to_cart`, `purchased`) on the latest earlier view of the same item in the session | They happen on a page that is already loaded, so there is nothing to prerender. Kept as flags because cart and purchase are the session-state changes Phase 2 must invalidate on. |
| **Ties** (same visitor, same timestamp, 0.2% of events): the view sorts first, then the original file order | An action cannot happen before its page loads. |
| **Drop consecutive duplicates** (`A → A → B` becomes `A → B`), keeping the first timestamp and merging flags | A reload is not a navigation; keeping it gives "predict the current page" free hits (note 01). Returns (`A → B → A`) are kept. |
| **Drop sessions with 1 step** (after deduplication) | There is no next step to predict. |
| **Drop sessions with more than 100 steps** | Bots and crawlers. p99.99 of session length is ≈93 events; the longest has 417 in under two hours. Removes 0.01% of sessions but 1.3% of steps. |
| **No minimum item support** | Papers drop items seen fewer than 5 times, which removes the hardest cases. A store can't drop its rare products, so we keep them. If we need to compare with a paper, we add its filter as a separate variant. |
| **Temporal split by session start:** last 7 days = test, the 7 before = validation, the rest = train | No leakage from the future (note 01). A session crossing a cut goes with its start. The cuts fall at ≈03:00 UTC, which matches the store's apparent day boundary. |
| **Test items unseen in training are kept** | They count as misses in the harness (#3). The share is reported below. |
| **`returning`** = the visitor had an earlier session, computed **before** any filter | A visitor whose first visit was a single view is still returning. Used for the new vs returning breakdown. |

### Result

| Stage | Before | After | Removed |
|---|---|---|---|
| Views kept as steps; actions become flags | 2,756,101 events | 2,664,312 steps | 91,789 actions |
| Drop consecutive duplicates | 2,664,312 | 2,447,759 | 216,553 (8.1%) |
| Drop sessions with 1 step | 2,447,759 | 952,817 | 1,494,942 (61.1%) |
| Drop sessions with > 100 steps | 952,817 | 940,324 | 12,493 (1.3%) |

Sessions: 1,761,675 after sessionizing, **260,751 kept** (14.8%).

Actions: 26,272 of 91,789 (28.6%) have no earlier view of the same item in their session, so they set no flag. Most are add-to-carts of items the visitor **never** viewed in the whole dataset, likely quick-add from listing pages, which this data does not log. Another sign that product views alone are a lower bound on real navigation.

| Split | From (UTC) | Sessions | Steps | Test cases | Items | Steps/session (mean, median) | Returning | Targets unseen in training |
|---|---|---|---|---|---|---|---|---|
| train | 2015-05-03 03:00 | 237,695 | 860,297 | 622,602 | 114,406 | 3.62, 2 | 27.6% | – |
| valid | 2015-09-04 02:58 | 12,320 | 43,150 | 30,830 | 20,136 | 3.50, 2 | 29.1% | 9.9% |
| test | 2015-09-11 02:58 | 10,736 | 36,877 | 26,141 | 17,542 | 3.43, 2 | 30.3% | 7.4% |

Test cases = steps after the first (every-step evaluation). Unseen targets: validation against train; test against train + validation, because the final model is retrained on both.

**Takeaway:** sessions are short (median 2 steps, so most give a single test case) and ~7–10% of targets are impossible to hit for any model that only knows past items. That caps Hit@k for every model before we start.
