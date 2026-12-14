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

## Preprocessing (#7)

`uv run python -m aotr_research.preprocess diginetica`. Same pipeline as RetailRocket from deduplication on, with these differences:

- **Native sessions.** Order within a session follows `timeframe`, then file order.
- **`returning`** = a logged-in user with an earlier session. Anonymous sessions are **unknown**. Logged-in sessions almost disappear at the end of the data: 34% of training sessions have a user id, but only 5% of validation and 4% of test. **The new vs returning breakdown on test rests on very few sessions.**
- **Purchases** (`train-purchases.csv`) flag the last view of the bought item in the session. 7,013 of 17,508 bought pairs (40%) have no view of that item in the session; they set no flag. There is no add-to-cart event.
- **Category:** `product-categories.csv`, one per item, 1,217 categories, 100% coverage.

| Stage | Before | After | Removed |
|---|---|---|---|
| Drop consecutive duplicates | 1,235,380 | 1,163,115 | 72,265 (5.8%) |
| Drop sessions with 1 step | 1,163,115 | 1,062,326 | 100,789 (8.7%) |
| Drop sessions with > 100 steps | 1,062,326 | 1,062,326 | 0 |

| Split | From (UTC) | Sessions | Test cases | Items | Steps/session (mean, median) | Targets unseen in training |
|---|---|---|---|---|---|---|
| train | 2016-01-01 | 181,074 | 738,364 | 114,627 | 5.08, 4 | – |
| valid | 2016-05-18 | 12,087 | 48,715 | 25,513 | 5.03, 4 | 6.6% |
| test | 2016-05-25 | 16,374 | 65,712 | 30,170 | 5.01, 4 | 5.9% |

**Shoppers stay in their category.** On validation, the next product is in the same category as the current one 88% of the time (YOOCHOOSE: 81%, with only 12 categories). Any category metric has to be read against this trivial "same category" predictor.
