# Data card: Diginetica (CIKM Cup 2016)

| | |
|---|---|
| Source | Kaggle `profalbusdumbledore/diginetica-dataset` (community mirror; file names match the original release) |
| License | Not stated on the mirror. Treat as research use only; never redistributed |
| Files used | `train-item-views.csv`, `train-purchases.csv`, `products.csv`, `product-categories.csv` |
| Period | 2016-01-01 → 2016-06-01 (5 months) |

## Fields (`train-item-views.csv`, `;`-separated)

`sessionId`, `userId` (`NA` when anonymous), `itemId`, `timeframe` (ms, relative within the day), `eventdate` (day).

## Raw statistics (item views)

| Metric | Value |
|---|---|
| Views | 1,235,380 |
| Sessions | 310,324 |
| Items | 122,993 |
| Views per session | mean 3.98, p50 3, p90 9, p99 19, max 87 |
| Sessions with a single view | 29.2% |
| Consecutive duplicate views | 5.8% |
| Views per item | mean 10.0, p50 3, p90 22, p99 121 |
| Items with < 5 views | 63.8% |
| Share of views on top 1% of items | 21.6% |
| Views from logged-in users | 30.2% (87,934 users) |

## Quirks

- **Native sessions**, plus a **user id for 30% of views**: the only dataset where we can split new vs returning visitors reliably.
- **Coarse time.** Event time is a date plus a relative offset; within a session the order is reliable, but exact clock times are not.
- **Category available** via `product-categories.csv` (one category per item).
- **Search queries skipped.** The 870 MB query log is not downloaded; Phase 0 models product views only.
- **Long tail like RetailRocket**: 64% of items have fewer than 5 views.
