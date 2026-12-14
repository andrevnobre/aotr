"""Export page views from a PostHog project and count usable sessions.

Usage:
    uv run python -m aotr_research.posthog --project 12345 --days 90

Reads only what next-page prediction needs: the anonymous session id, the
timestamp, the host and the path of each `$pageview`. No distinct_id, no
person properties. Output goes to data/posthog/ (never committed):

- pageviews.parquet: session, ts, host, path, page_type
- summary.md: how many sessions are usable, per week and per page type

Needs a **personal** API key with read access to queries (`phx_...`; the
project token `phc_...` can only send events). Put it in the environment
variable POSTHOG_PERSONAL_API_KEY, or in research/.env as
POSTHOG_PERSONAL_API_KEY=phx_... (.env files are git-ignored).

Page types come from data/posthog/page_types.json, a list of
[regex, type] or [regex, type, "match"] entries matched against the path in
order; the first match wins and unmatched paths are "other". A page's
identity (the "item" models predict) is its path, or with "match" only
the matched part, which drops trailing slugs (/product/12/blue-mug →
/product/12). Paths of type "exclude" (admin,
internal tools) are dropped. The file lives under data/ because routes are
site-specific.
"""

import argparse
import json
import os
import re
import sys
import urllib.error
import urllib.request
from datetime import UTC, datetime, timedelta
from pathlib import Path

import polars as pl

from aotr_research.datasets import DATA_DIR

OUT = DATA_DIR / "posthog"
ENV_FILE = Path(__file__).resolve().parents[2] / ".env"
PAGE_LIMIT = 50_000  # rows per query; a window is split in half if it is full

QUERY = """
SELECT properties.$session_id, timestamp, properties.$host, properties.$pathname
FROM events
WHERE event = '$pageview'
  AND timestamp >= toDateTime('{start}') AND timestamp < toDateTime('{end}')
  AND properties.$session_id IS NOT NULL
ORDER BY timestamp
LIMIT {limit}
"""


def api_key() -> str:
    key = os.environ.get("POSTHOG_PERSONAL_API_KEY")
    if not key and ENV_FILE.exists():
        for line in ENV_FILE.read_text().splitlines():
            if line.startswith("POSTHOG_PERSONAL_API_KEY="):
                key = line.split("=", 1)[1].strip().strip("'\"")
    if not key:
        sys.exit(f"set POSTHOG_PERSONAL_API_KEY or add it to {ENV_FILE}")
    if key.startswith("phc_"):
        sys.exit("that is a project token (phc_), which can only send events: use a personal API key (phx_)")
    return key


def query(host: str, project: str, key: str, start: datetime, end: datetime) -> list[list]:
    body = {"query": {"kind": "HogQLQuery", "query": QUERY.format(start=f"{start:%Y-%m-%d %H:%M:%S}", end=f"{end:%Y-%m-%d %H:%M:%S}", limit=PAGE_LIMIT)}}
    req = urllib.request.Request(
        f"{host}/api/projects/{project}/query/",
        data=json.dumps(body).encode(),
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return json.load(r)["results"]
    except urllib.error.HTTPError as e:
        sys.exit(f"PostHog API error {e.code}: {e.read().decode()[:500]}")


def fetch(host: str, project: str, key: str, start: datetime, end: datetime) -> list[list]:
    """Fetch [start, end) one day at a time, splitting any window that hits the row limit."""
    rows, windows = [], []
    t = start
    while t < end:
        windows.append((t, min(t + timedelta(days=1), end)))
        t += timedelta(days=1)
    while windows:
        a, b = windows.pop(0)
        got = query(host, project, key, a, b)
        if len(got) >= PAGE_LIMIT:
            mid = a + (b - a) / 2
            windows[:0] = [(a, mid), (mid, b)]
            continue
        rows += got
        print(f"{a:%Y-%m-%d %H:%M}: {len(got):,} page views", file=sys.stderr)
    return rows


def _match(path: str | None, compiled: list) -> tuple[str, str]:
    for rx, t, use_match in compiled:
        m = rx.search(path) if path is not None else None
        if m:
            return t, (m.group(0) if use_match else path)
    return "other", path or ""


def _compile(rules: list) -> list:
    return [(re.compile(r[0]), r[1], len(r) > 2 and r[2] == "match") for r in rules]


def classify(paths: pl.Series, rules: list) -> pl.Series:
    compiled = _compile(rules)
    return paths.map_elements(lambda p: _match(p, compiled)[0], return_dtype=pl.Utf8)


def page_ids(paths: pl.Series, rules: list) -> pl.Series:
    compiled = _compile(rules)
    return paths.map_elements(lambda p: _match(p, compiled)[1], return_dtype=pl.Utf8)


def prepare(test_days: int = 42, products_only: bool = False) -> str:
    """Turn the export into steps for the harness, like the Phase 0 datasets:
    consecutive repeats removed, sessions with 1 page or > 100 dropped,
    split by session start (the last `test_days` = test, the rest = train).
    Writes data/processed/posthog[-products]/{train,test}.parquet."""
    from aotr_research.preprocess import MAX_SESSION_STEPS, drop_consecutive_duplicates, number_steps, session_length_filter

    rules = json.loads((OUT / "page_types.json").read_text())
    df = pl.read_parquet(OUT / "pageviews.parquet")
    if products_only:
        df = df.filter(pl.col("page_type") == "product")
    df = df.with_columns(page=page_ids(df["path"], rules))
    steps = df.sort("session", "ts", maintain_order=True).select(
        "session",
        visitor=pl.col("session"),
        ts=pl.col("ts"),
        item=pl.col("page"),
        added_to_cart=pl.lit(False),
        purchased=pl.lit(False),
        returning=pl.lit(None, dtype=pl.Boolean),
    )
    steps = number_steps(session_length_filter(drop_consecutive_duplicates(steps), 2, MAX_SESSION_STEPS))
    start = pl.col("ts").min().over("session")
    cut = steps["ts"].max() - timedelta(days=test_days)
    name = "posthog-products" if products_only else "posthog"
    out = DATA_DIR / "processed" / name
    out.mkdir(parents=True, exist_ok=True)
    for split, part in [("train", steps.filter(start < cut)), ("test", steps.filter(start >= cut))]:
        part.write_parquet(out / f"{split}.parquet")
        print(f"{name} {split}: {part['session'].n_unique():,} sessions, {part.height - part['session'].n_unique():,} cases, {part['item'].n_unique():,} pages")
    return name


def summarize(df: pl.DataFrame, days: int) -> str:
    # Consecutive repeats (reloads, same path twice) are not navigations, as in Phase 0.
    df = df.sort("session", "ts").filter(
        (pl.col("path") != pl.col("path").shift(1).over("session")).fill_null(True)
    )
    per = df.group_by("session").agg(
        n=pl.len(),
        products=(pl.col("page_type") == "product").sum(),
        start=pl.col("ts").min(),
    )
    multi = per.filter(pl.col("n") >= 2)
    weekly = (
        multi.with_columns(week=pl.col("start").dt.truncate("1w"))
        .group_by("week").len().sort("week")
    )
    transitions = (multi["n"] - 1).sum()
    types = df.group_by("page_type").len().sort("len", descending=True)
    lines = [
        "# PostHog export: usable sessions",
        "",
        f"Period: last {days} days, {df['ts'].min()} → {df['ts'].max()} (UTC).",
        "",
        "| | Count |",
        "|---|---|",
        f"| Page views (after removing consecutive repeats) | {df.height:,} |",
        f"| Sessions | {per.height:,} |",
        f"| Sessions with ≥ 2 pages (usable) | {multi.height:,} ({multi.height / per.height:.1%}) |",
        f"| Transitions (test cases) in usable sessions | {transitions:,} |",
        f"| Sessions with ≥ 2 product pages | {(per['products'] >= 2).sum():,} |",
        f"| Pages per usable session (mean / median) | {multi['n'].mean():.2f} / {multi['n'].median():g} |",
        "",
        "Reference: the RetailRocket test split had 10,736 sessions and 26,141 test cases (7 days).",
        "",
        "## Usable sessions per week",
        "",
        "| Week of | Sessions with ≥ 2 pages |",
        "|---|---|",
        *[f"| {w:%Y-%m-%d} | {n:,} |" for w, n in weekly.iter_rows()],
        "",
        "## Page types",
        "",
        "| Type | Page views | Share |",
        "|---|---|---|",
        *[f"| {t} | {n:,} | {n / df.height:.1%} |" for t, n in types.iter_rows()],
    ]
    return "\n".join(lines) + "\n"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--project", required=True, help="PostHog project id")
    ap.add_argument("--host", default="https://us.posthog.com", help="PostHog app host (not the ingestion host)")
    ap.add_argument("--days", type=int, default=90)
    ap.add_argument("--exclude-host", action="append", default=["localhost", "127.0.0.1", ".vercel.app"],
                    help="drop page views whose host contains this (repeatable)")
    args = ap.parse_args()

    rules_file = OUT / "page_types.json"
    if not rules_file.exists():
        sys.exit(f"missing {rules_file}: a JSON list of [regex, page_type] pairs")
    rules = json.loads(rules_file.read_text())

    end = datetime.now(UTC).replace(minute=0, second=0, microsecond=0, tzinfo=None)
    start = end - timedelta(days=args.days)
    rows = fetch(args.host.rstrip("/"), args.project, api_key(), start, end)
    if not rows:
        sys.exit("no page views returned")

    df = pl.DataFrame(rows, schema=["session", "ts", "host", "path"], orient="row").with_columns(
        ts=pl.col("ts").str.to_datetime(time_zone="UTC").dt.replace_time_zone(None)
    )
    before = df.height
    df = df.filter(~pl.any_horizontal(pl.col("host").fill_null("").str.contains(h, literal=True) for h in args.exclude_host))
    df = df.with_columns(page_type=classify(df["path"], rules))
    excluded = df.filter(pl.col("page_type") == "exclude").height
    df = df.filter(pl.col("page_type") != "exclude")
    print(f"dropped {before - df.height - excluded:,} views from excluded hosts and {excluded:,} excluded paths", file=sys.stderr)

    OUT.mkdir(parents=True, exist_ok=True)
    df.write_parquet(OUT / "pageviews.parquet")
    text = summarize(df, args.days)
    (OUT / "summary.md").write_text(text)
    print(text)


if __name__ == "__main__":
    main()
