"""Print raw statistics for a dataset, used to write its data card.

Usage:
    uv run python -m aotr_research.datacard retailrocket

These are statistics of the raw files, before any sessionization or
filtering (that is issue #2). They describe what we start from.
"""

import sys

import polars as pl

from aotr_research.datasets import DATASETS


def _quantiles(s: pl.Series) -> str:
    qs = [0.5, 0.9, 0.99]
    vals = ", ".join(f"p{int(q * 100)}={s.quantile(q, 'nearest'):g}" for q in qs)
    return f"mean={s.mean():.2f}, {vals}, max={s.max()}"


def _consecutive_dupes(df: pl.DataFrame, group: str, order: str) -> float:
    d = df.sort([group, order]).with_columns(
        dup=(pl.col("item") == pl.col("item").shift(1)) & (pl.col(group) == pl.col(group).shift(1))
    )
    return d["dup"].mean()


def load(name: str) -> pl.DataFrame:
    """Load a dataset's view/click events in a common shape:
    group (visitor or session id), ts (datetime), item, plus extra columns."""
    ds = DATASETS[name]
    if name == "retailrocket":
        df = pl.read_csv(ds.dir / "events.csv")
        return df.select(
            group=pl.col("visitorid"),
            ts=pl.from_epoch("timestamp", time_unit="ms"),
            item=pl.col("itemid"),
            event=pl.col("event"),
        )
    if name == "yoochoose":
        df = pl.read_csv(
            ds.dir / "yoochoose-clicks.dat",
            has_header=False,
            new_columns=["session", "ts", "item", "category"],
            schema_overrides={"category": pl.Utf8},
        )
        return df.select(
            group=pl.col("session"),
            ts=pl.col("ts").str.to_datetime("%Y-%m-%dT%H:%M:%S%.3fZ"),
            item=pl.col("item"),
            category=pl.col("category"),
        )
    if name == "diginetica":
        df = pl.read_csv(ds.dir / "train-item-views.csv", separator=";", null_values="NA")
        return df.select(
            group=pl.col("sessionId"),
            ts=pl.col("eventdate").str.to_date().cast(pl.Datetime) + pl.duration(milliseconds=pl.col("timeframe")),
            item=pl.col("itemId"),
            user=pl.col("userId"),
        )
    raise ValueError(name)


def report(name: str) -> None:
    df = load(name)
    group_label = "visitors" if name == "retailrocket" else "sessions"
    print(f"# {name}")
    print(f"rows: {df.height:,}")
    print(f"{group_label}: {df['group'].n_unique():,}")
    print(f"items: {df['item'].n_unique():,}")
    print(f"time range: {df['ts'].min()} → {df['ts'].max()}")
    per_group = df.group_by("group").len()["len"]
    print(f"events per {group_label[:-1]}: {_quantiles(per_group)}")
    print(f"{group_label} with 1 event: {(per_group == 1).mean():.1%}")
    print(f"consecutive duplicate events: {_consecutive_dupes(df, 'group', 'ts'):.1%}")
    item_counts = df.group_by("item").len()["len"]
    print(f"events per item: {_quantiles(item_counts)}")
    print(f"items with <5 events: {(item_counts < 5).mean():.1%}")
    top = item_counts.sort(descending=True)
    top1 = top.head(max(1, len(top) // 100)).sum() / top.sum()
    print(f"share of events on top 1% of items: {top1:.1%}")
    if "event" in df.columns:
        print("event types:", dict(df["event"].value_counts().iter_rows()))
    if "category" in df.columns:
        c = df["category"]
        print(
            f"category field: missing(0)={(c == '0').mean():.1%}, special offer(S)={(c == 'S').mean():.1%}, "
            f"category 1-12={c.is_in([str(i) for i in range(1, 13)]).mean():.1%}, brand(other)="
            f"{(~c.is_in(['0', 'S'] + [str(i) for i in range(1, 13)])).mean():.1%}"
        )
    if "user" in df.columns:
        logged = df.filter(pl.col("user").is_not_null())
        print(f"events from logged-in users: {logged.height / df.height:.1%} ({logged['user'].n_unique():,} users)")


if __name__ == "__main__":
    for n in sys.argv[1:] or list(DATASETS):
        report(n)
        print()
