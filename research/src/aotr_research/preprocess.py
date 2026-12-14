"""Sessionize and preprocess a dataset, then split it in time.

Usage:
    uv run python -m aotr_research.preprocess retailrocket

Writes data/processed/<name>/{train,valid,test}.parquet and a markdown log
(preprocess.md) with every filter and how many rows it removed. Choices and
their reasons are in research/datasets/<name>.md.

Output: one row per step (a product page view), with columns
    session, visitor, step (0-based), ts, item,
    added_to_cart, purchased  (same item, before the next view),
    returning                 (the visitor had an earlier session)
"""

import sys
from dataclasses import dataclass, field
from datetime import timedelta

import polars as pl

from aotr_research.datasets import DATA_DIR

SESSION_GAP = timedelta(minutes=30)
MAX_SESSION_STEPS = 100
VALID_DAYS = 7
TEST_DAYS = 7

# Order of events sharing the same visitor and timestamp: the view comes first.
_EVENT_ORDER = {"view": 0, "addtocart": 1, "transaction": 2}


@dataclass
class Log:
    lines: list[str] = field(default_factory=list)

    def step(self, what: str, before: pl.DataFrame, after: pl.DataFrame, unit: str = "rows") -> None:
        removed = before.height - after.height
        pct = removed / before.height if before.height else 0.0
        self.lines.append(f"| {what} | {before.height:,} | {after.height:,} | {removed:,} ({pct:.1%}) | {unit} |")

    def note(self, text: str) -> None:
        self.lines.append(text)


def sessionize(events: pl.DataFrame, gap: timedelta = SESSION_GAP) -> pl.DataFrame:
    """Cut each visitor's events into sessions: a gap longer than `gap`
    starts a new session. Input: visitor, ts, item, event.
    Adds `session` (global id, in visitor/time order) and `returning`."""
    df = events.with_columns(_ord=pl.col("event").replace_strict(_EVENT_ORDER)).sort(
        ["visitor", "ts", "_ord"], maintain_order=True
    )
    prev_ts = pl.col("ts").shift(1).over("visitor")
    df = df.with_columns(_new=prev_ts.is_null() | ((pl.col("ts") - prev_ts) > gap))
    df = df.with_columns(session=pl.col("_new").cum_sum() - 1)
    # Returning = not the visitor's first session. Computed before any filter,
    # so a visitor whose earlier session was a single view still counts.
    first = pl.col("session").min().over("visitor")
    return df.with_columns(returning=pl.col("session") != first).drop("_new", "_ord")


def to_steps(df: pl.DataFrame) -> tuple[pl.DataFrame, int]:
    """Turn sessionized events into navigation steps.

    A step is a product view. Add-to-cart and transaction events happen on
    a page already loaded, so they are not navigations: they become flags
    on the latest earlier view of the same item in the session (checkout
    often comes after browsing other items). Actions with no earlier view
    of that item in the session set no flag; their count is returned
    alongside the steps.
    """
    df = df.with_columns(_view_idx=(pl.col("event") == "view").cum_sum().over("session"))
    views = df.filter(pl.col("event") == "view")
    actions = df.filter(pl.col("event") != "view").select(
        "session",
        "item",
        "_view_idx",
        added_to_cart=pl.col("event") == "addtocart",
        purchased=pl.col("event") == "transaction",
    )
    # Match each action to the latest view (by position) of the same item in its session.
    matched = actions.sort("_view_idx").join_asof(
        views.select("session", "item", "_view_idx", _target=pl.col("_view_idx")).sort("_view_idx"),
        on="_view_idx",
        by=["session", "item"],
        strategy="backward",
        check_sortedness=False,  # sorted globally by _view_idx; asof matches within each group
    )
    orphaned = matched["_target"].null_count()
    flags = (
        matched.drop_nulls("_target")
        .group_by("session", "item", "_target")
        .agg(pl.col("added_to_cart").any(), pl.col("purchased").any())
        .rename({"_target": "_view_idx"})
    )
    steps = views.join(flags, on=["session", "_view_idx", "item"], how="left").with_columns(
        pl.col("added_to_cart").fill_null(False), pl.col("purchased").fill_null(False)
    )
    return steps.sort("session", "ts", "_view_idx").drop("event", "_view_idx"), orphaned


def drop_consecutive_duplicates(steps: pl.DataFrame) -> pl.DataFrame:
    """A → A → B becomes A → B (a reload is not a navigation). Flags of the
    dropped repeats are merged into the step that is kept."""
    run = (pl.col("item") != pl.col("item").shift(1).over("session")).fill_null(True).cum_sum()
    steps = steps.with_columns(_run=run)
    return (
        steps.group_by("_run", maintain_order=True)
        .agg(
            pl.col("session", "visitor", "ts", "item", "returning").first(),
            pl.col("added_to_cart").any(),
            pl.col("purchased").any(),
        )
        .drop("_run")
    )


def number_steps(steps: pl.DataFrame) -> pl.DataFrame:
    return steps.with_columns(step=pl.int_range(pl.len()).over("session"))


def session_length_filter(steps: pl.DataFrame, min_len: int, max_len: int) -> pl.DataFrame:
    n = pl.len().over("session")
    return steps.filter((n >= min_len) & (n <= max_len))


def temporal_split(
    steps: pl.DataFrame, valid_days: int = VALID_DAYS, test_days: int = TEST_DAYS
) -> tuple[pl.DataFrame, pl.DataFrame, pl.DataFrame, dict[str, object]]:
    """Assign each session by its start time: the last `test_days` go to
    test, the `valid_days` before them to validation, the rest to train."""
    end = steps["ts"].max()
    test_start = end - timedelta(days=test_days)
    valid_start = test_start - timedelta(days=valid_days)
    start = pl.col("ts").min().over("session")
    train = steps.filter(start < valid_start)
    valid = steps.filter((start >= valid_start) & (start < test_start))
    test = steps.filter(start >= test_start)
    cuts = {"first event": steps["ts"].min(), "valid start": valid_start, "test start": test_start, "last event": end}
    return train, valid, test, cuts


def _share(s: pl.Series) -> str:
    """Share of True among known values, and how many are unknown."""
    known = s.drop_nulls()
    if known.len() == 0:
        return "unknown"
    out = f"{known.mean():.1%}"
    return out + (f" of {known.len() / s.len():.0%} known" if known.len() < s.len() else "")


def _summary(name: str, df: pl.DataFrame, train_items: set[int] | None) -> str:
    sessions = df["session"].n_unique()
    lens = df.group_by("session").len()["len"]
    row = (
        f"| {name} | {sessions:,} | {df.height:,} | {df.height - sessions:,} | {df['item'].n_unique():,} "
        f"| {lens.mean():.2f} / {lens.median():g} | "
        f"{_share(df.group_by('session').agg(pl.col('returning').first())['returning'])} |"
    )
    if train_items is not None:
        # Targets (steps after the first) whose item never appears in train: guaranteed misses.
        targets = df.filter(pl.col("step") > 0)
        unseen = (~targets["item"].is_in(list(train_items))).mean()
        row += f" {unseen:.1%} |"
    else:
        row += " – |"
    return row


def load_retailrocket() -> pl.DataFrame:
    df = pl.read_csv(DATA_DIR / "retailrocket" / "events.csv")
    return df.select(
        visitor=pl.col("visitorid"),
        ts=pl.from_epoch("timestamp", time_unit="ms"),
        item=pl.col("itemid"),
        event=pl.col("event"),
    )


def preprocess_retailrocket() -> None:
    log = Log()
    log.note("| Stage | Before | After | Removed | Unit |\n|---|---|---|---|---|")
    raw = load_retailrocket()
    sess = sessionize(raw)
    steps, orphaned = to_steps(sess)
    n_actions = raw.height - steps.height
    log.note(
        f"| Views kept as steps; add-to-cart / transaction become flags on them | {raw.height:,} | "
        f"{steps.height:,} | {n_actions:,} ({n_actions / raw.height:.1%}) | events → steps |"
    )
    notes = [
        f"\nActions: {n_actions:,}, of which {orphaned:,} ({orphaned / n_actions:.1%}) had no earlier view "
        "of the same item in their session and set no flag (mostly add-to-carts of items the visitor never viewed: likely quick-add from listing pages, which the data does not log).",
        f"\nSessions: {sess['session'].n_unique():,} after sessionizing (30-min gap) → {{kept:,}} kept.",
    ]
    finish("retailrocket", steps, log, notes)


def finish(name: str, steps: pl.DataFrame, log: Log, notes: list[str], categories: pl.DataFrame | None = None) -> None:
    """Shared second half: deduplicate, filter, split, write. `steps` has
    session, visitor, ts, item, added_to_cart, purchased, returning, sorted
    by session and time. `{kept}` in a note is replaced by the sessions kept."""
    dedup = drop_consecutive_duplicates(steps)
    log.step("Drop consecutive duplicates", steps, dedup, "steps")
    short = session_length_filter(dedup, 2, 10**9)
    log.step("Drop sessions with 1 step", dedup, short, "steps")
    final = number_steps(session_length_filter(short, 2, MAX_SESSION_STEPS))
    log.step(f"Drop sessions with > {MAX_SESSION_STEPS} steps (bots)", short, final, "steps")
    for n in notes:
        log.note(n.replace("{kept:,}", f"{final['session'].n_unique():,}"))

    train, valid, test, cuts = temporal_split(final)
    log.note("\n| Cut | Time (UTC) |\n|---|---|")
    for k, v in cuts.items():
        log.note(f"| {k} | {v} |")

    train_items = set(train["item"].unique().to_list())
    train_valid_items = set(pl.concat([train, valid])["item"].unique().to_list())
    log.note(
        "\n| Split | Sessions | Steps | Test cases | Items | Steps per session (mean / median) | Returning | "
        "Targets unseen in training |\n|---|---|---|---|---|---|---|---|"
    )
    log.note(_summary("train", train, None))
    log.note(_summary("valid", valid, train_items))
    log.note(_summary("test", test, train_valid_items))
    log.note("\nUnseen targets: valid against train; test against train + valid (the final model is retrained on both).")

    out = DATA_DIR / "processed" / name
    out.mkdir(parents=True, exist_ok=True)
    for split, df in [("train", train), ("valid", valid), ("test", test)]:
        df.select("session", "visitor", "step", "ts", "item", "added_to_cart", "purchased", "returning").write_parquet(
            out / f"{split}.parquet"
        )
    if categories is not None:
        categories.write_parquet(out / "categories.parquet")
        items = final["item"].unique()
        known = items.is_in(categories["item"].implode()).mean()
        log.note(f"\nCategories: {categories['category'].n_unique():,}; {known:.1%} of kept items have one.")
    text = f"# Preprocessing log: {name}\n\n" + "\n".join(log.lines) + "\n"
    (out / "preprocess.md").write_text(text)
    print(text)
    print(f"written to {out}")


def flag_purchases(views: pl.DataFrame, buys: pl.DataFrame) -> tuple[pl.DataFrame, int]:
    """Flag the last view of each bought (session, item). Returns the steps
    and how many bought pairs had no view of that item in the session."""
    pairs = buys.select("session", "item").unique()
    last = views.group_by("session", "item").agg(ts=pl.col("ts").max())
    flagged = last.join(pairs, on=["session", "item"], how="semi").with_columns(purchased=pl.lit(True))
    orphaned = pairs.join(last, on=["session", "item"], how="anti").height
    steps = views.join(flagged, on=["session", "item", "ts"], how="left").with_columns(
        pl.col("purchased").fill_null(False), added_to_cart=pl.lit(False)
    )
    return steps, orphaned


def preprocess_yoochoose() -> None:
    d = DATA_DIR / "yoochoose"
    raw = pl.read_csv(
        d / "yoochoose-clicks.dat",
        has_header=False,
        new_columns=["session", "ts", "item", "category"],
        schema_overrides={"category": pl.Utf8},
    ).with_row_index("_row")
    views = raw.select(
        "session",
        "_row",
        visitor=pl.col("session"),  # no user id: each session is its own visitor
        ts=pl.col("ts").str.to_datetime("%Y-%m-%dT%H:%M:%S%.3fZ"),
        item=pl.col("item"),
        returning=pl.lit(None, dtype=pl.Boolean),  # unknown without a user id
    )
    buys = pl.read_csv(d / "yoochoose-buys.dat", has_header=False, new_columns=["session", "ts", "item", "price", "qty"])
    steps, orphaned = flag_purchases(views, buys)
    steps = steps.sort("session", "ts", "_row").drop("_row")
    log = Log()
    n_pairs = buys.select("session", "item").unique().height
    log.note("| Stage | Before | After | Removed | Unit |\n|---|---|---|---|---|")
    # Category: the click context holds a real category (1-12) on a minority of clicks; take each item's most frequent one.
    real = raw.filter(pl.col("category").is_in([str(i) for i in range(1, 13)]))
    categories = (
        real.group_by("item", "category").len()
        .sort(["item", "len", "category"], descending=[False, True, False])
        .group_by("item", maintain_order=True).first()
        .select("item", "category")
    )
    notes = [
        f"\nPurchases: {n_pairs:,} bought (session, item) pairs; {orphaned:,} had no click on the item in the session and set no flag.",
        "\nSessions are native; `returning` is unknown (no user id).",
        "\nCategory per item: its most frequent real category (1–12) in the click context; brand and special-offer contexts are ignored. Only 12 categories: too coarse for the category pivot to mean much.",
    ]
    finish("yoochoose", steps, log, notes, categories)


def preprocess_diginetica() -> None:
    d = DATA_DIR / "diginetica"
    raw = pl.read_csv(d / "train-item-views.csv", separator=";", null_values="NA").with_row_index("_row")
    views = raw.select(
        session=pl.col("sessionId"),
        user=pl.col("userId"),
        ts=pl.col("eventdate").str.to_date().cast(pl.Datetime) + pl.duration(milliseconds=pl.col("timeframe")),
        item=pl.col("itemId"),
        _row=pl.col("_row"),
    ).sort("session", "ts", "_row")
    # Returning: a logged-in user with an earlier session (by start time). Anonymous: unknown.
    starts = views.group_by("session").agg(pl.col("user").first(), start=pl.col("ts").min())
    starts = starts.with_columns(
        returning=pl.when(pl.col("user").is_null())
        .then(None)
        .otherwise(pl.col("start") > pl.col("start").min().over("user"))
    )
    views = views.join(starts.select("session", "returning"), on="session").with_columns(
        visitor=pl.coalesce(pl.col("user"), -pl.col("session"))
    )
    buys = pl.read_csv(d / "train-purchases.csv", separator=";", null_values="NA").select(
        session=pl.col("sessionId"), item=pl.col("itemId")
    )
    steps, orphaned = flag_purchases(views.select("session", "visitor", "ts", "item", "returning", "_row"), buys)
    steps = steps.sort("session", "ts", "_row").drop("_row")
    categories = pl.read_csv(d / "product-categories.csv", separator=";").select(item="itemId", category=pl.col("categoryId").cast(pl.Utf8))
    log = Log()
    log.note("| Stage | Before | After | Removed | Unit |\n|---|---|---|---|---|")
    n_pairs = buys.unique().height
    notes = [
        f"\nPurchases: {n_pairs:,} bought (session, item) pairs; {orphaned:,} had no view of the item in the session and set no flag.",
        "\nSessions are native. `returning` is known only for logged-in users; anonymous sessions are unknown. "
        "Time = event date + timeframe, so order within a session is reliable but clock times are approximate.",
    ]
    finish("diginetica", steps, log, notes, categories)


PREPROCESSORS = {"retailrocket": preprocess_retailrocket, "yoochoose": preprocess_yoochoose, "diginetica": preprocess_diginetica}

if __name__ == "__main__":
    names = sys.argv[1:] or list(PREPROCESSORS)
    for n in names:
        if n not in PREPROCESSORS:
            sys.exit(f"no preprocessor for {n!r} yet. Known: {', '.join(PREPROCESSORS)}")
        PREPROCESSORS[n]()
