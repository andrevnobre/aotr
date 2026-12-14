# Data card: YOOCHOOSE (RecSys Challenge 2015)

| | |
|---|---|
| Source | Kaggle `chadgostopp/recsys-challenge-2015` (community mirror; files match the original release) |
| License | CC BY-NC-ND 4.0 (per the dataset README). Research use only; never redistributed |
| Files used | `yoochoose-clicks.dat`, `yoochoose-buys.dat` |
| Period | 2014-04-01 → 2014-09-30 (6 months) |

## Fields (`yoochoose-clicks.dat`, no header)

`session`, `timestamp` (ISO 8601, UTC), `item`, `category` (see quirks).

## Raw statistics (clicks)

| Metric | Value |
|---|---|
| Clicks | 33,003,944 |
| Sessions | 9,249,729 |
| Items | 52,739 |
| Clicks per session | mean 3.57, p50 2, p90 7, p99 18, max 200 |
| Sessions with a single click | 13.6% |
| Consecutive duplicate clicks | 12.2% |
| Clicks per item | mean 626, p50 22, p90 960, p99 12,634 |
| Items with < 5 clicks | 28.0% |
| Share of clicks on top 1% of items | 34.9% |

## Quirks

- **Native sessions**, already cut by the retailer.
- **The `category` field is a click context, not a product category.** `0` = missing (49.5%), `S` = special offer (32.6%), `1`–`12` = real category (17.6%), long numbers = brand (0.2%). The category breakdown will only be meaningful on a minority of clicks.
- **Large.** 33M rows. Most papers use only the most recent 1/64 or 1/4 of the training data. **Decision: we use the full 6 months.** Our numbers are therefore not directly comparable with papers that use those fractions.
- **Densest catalogue of the three.** Fewer items and more clicks per item, so Markov rows are much better populated than in RetailRocket or Diginetica.
- **Timezone.** Same 03:00 UTC boundary as RetailRocket.
