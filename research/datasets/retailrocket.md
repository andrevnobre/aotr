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

- **No session id.** Only `visitorid`; we sessionize with a 30-minute gap (#2).
- **Mostly one-event visitors.** 71% of visitors have a single event, so they produce no transition at all. Expect heavy filtering and low coverage.
- **Very long tail.** 61% of items have fewer than 5 events: the sparsity problem from note 02 at full strength.
- **Category is not in `events.csv`.** It lives in `item_properties_part*.csv` (≈900 MB, property `categoryid`, time-stamped). Not downloaded yet; needed for the category breakdown.
- **Timezone.** The data starts and ends at 03:00 UTC, which suggests the store's day boundary was UTC+3. Day-based splits should use UTC consistently.
- **Outliers.** One visitor has 7,757 events, likely a bot or crawler. Worth a cap in preprocessing.
