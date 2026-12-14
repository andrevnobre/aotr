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

## Preprocessing (#7)

`uv run python -m aotr_research.preprocess yoochoose`. Same pipeline as RetailRocket from deduplication on (see its data card), with these differences:

- **Native sessions**, no sessionizing. Each session is its own visitor: `returning` is **unknown** (no user id).
- **Purchases** (`yoochoose-buys.dat`) flag the last click on the bought item in the session. All 1,049,817 bought (session, item) pairs have a click. There is no add-to-cart event.
- **Category per item:** its most frequent real category (1–12) in the click context; brand and special-offer contexts are ignored. 81% of kept items get one. **Only 12 categories**, so category metrics are coarse.

| Stage | Before | After | Removed |
|---|---|---|---|
| Drop consecutive duplicates | 33,003,944 | 28,971,544 | 4,032,400 (12.2%) |
| Drop sessions with 1 step | 28,971,544 | 26,478,390 | 2,493,154 (8.6%) |
| Drop sessions with > 100 steps | 26,478,390 | 26,426,635 | 51,755 (0.2%) |

| Split | From (UTC) | Sessions | Test cases | Items | Steps/session (mean, median) | Targets unseen in training |
|---|---|---|---|---|---|---|
| train | 2014-04-01 03:00 | 6,353,176 | 18,443,195 | 49,391 | 3.90, 3 | – |
| valid | 2014-09-16 03:00 | 252,591 | 749,281 | 20,696 | 3.97, 3 | 3.4% |
| test | 2014-09-23 03:00 | 150,417 | 477,975 | 18,941 | 4.18, 3 | 8.8% |

**Tuning on a sample.** Validation has 749k cases, too slow for grids with Session-kNN in pure Python. Tuning uses 20,000 validation sessions drawn at random with a fixed seed (`run.py --sample 20000`). The test run uses the whole test split.
