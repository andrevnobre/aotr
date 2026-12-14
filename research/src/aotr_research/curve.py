"""Learning curves: how prediction quality grows with training data.

Usage:
    uv run python -m aotr_research.curve

Exploratory, not a gate decision (docs/phase0-report.md stands). The
question: with N times more traffic, would a store reach the prefetch
gate? We extrapolate *performance against data volume*, not behaviour:
no synthetic sessions are generated.

For each dataset, models are trained on the N most recent training
sessions, for growing N, and always evaluated on the same held-out set:

- public datasets: the validation split (their test splits were spent on
  the gate). YOOCHOOSE: a fixed sample of 20,000 validation sessions.
- PostHog export (data/processed/posthog*): its test split, the last 6
  weeks. Prepared by aotr_research.posthog.prepare().

Settings are the ones chosen on validation in Phase 0; PostHog data reuses
RetailRocket's. Calibration is cross-fitted over two halves of the
evaluation sessions, so the hit rate at t = 0.10 is honest.

Writes research/results/curves.md (public datasets only) and
data/reports/curves-private.md (everything, never committed).
"""

import sys
from pathlib import Path

import polars as pl

from aotr_research.datasets import DATA_DIR
from aotr_research.evaluate import evaluate
from aotr_research.models import Markov2, SessionKNN

PUBLIC = {
    # dataset: (sizes, markov2 params, sknn params, eval sample)
    "retailrocket": ((1_000, 3_000, 10_000, 30_000, 100_000, 237_695), {"beta1": 10, "beta2": 2}, {"k": 10, "m": 1000, "weighting": "none"}, None),
    "diginetica": ((1_000, 3_000, 10_000, 30_000, 100_000, 181_074), {"beta1": 20, "beta2": 5}, {"k": 20, "m": 1000, "weighting": "linear"}, None),
    "yoochoose": ((1_000, 3_000, 10_000, 30_000, 100_000, 300_000, 1_000_000, 3_000_000, 6_353_176), {"beta1": 10, "beta2": 10}, {"k": 50, "m": 1000, "weighting": "linear"}, 20_000),
}
PRIVATE = {
    "posthog": ((100, 200, 400, 800, 1_546), {"beta1": 10, "beta2": 2}, {"k": 10, "m": 1000, "weighting": "none"}, None),
    "posthog-products": ((100, 200, 411), {"beta1": 10, "beta2": 2}, {"k": 10, "m": 1000, "weighting": "none"}, None),
}
PUBLIC_OUT = Path(__file__).resolve().parents[2] / "results" / "curves.md"
PRIVATE_OUT = DATA_DIR / "reports" / "curves-private.md"


def load(dataset: str, sample: int | None) -> tuple[pl.DataFrame, pl.DataFrame]:
    d = DATA_DIR / "processed" / dataset
    held = "test" if dataset.startswith("posthog") else "valid"
    train, ev = pl.read_parquet(d / "train.parquet"), pl.read_parquet(d / f"{held}.parquet")
    if sample:
        keep = ev["session"].unique().sort().sample(sample, seed=0)
        ev = ev.filter(pl.col("session").is_in(keep.implode()))
    return train, ev


def most_recent(train: pl.DataFrame, n: int) -> pl.DataFrame:
    starts = train.group_by("session").agg(start=pl.col("ts").min()).sort(["start", "session"], descending=True)
    keep = starts.head(n)["session"]
    return train.filter(pl.col("session").is_in(keep.implode()))


def run(dataset: str, sizes, m2, knn, sample) -> list[dict]:
    train, ev = load(dataset, sample)
    rows = []
    for n in sizes:
        sub = most_recent(train, n)
        for model in (Markov2(**m2), SessionKNN(**knn)):
            r = evaluate(model, dataset, "valid", data=(sub, ev), calibrate=True)
            t10 = next(x for x in r.thresholds["All steps"] if x["threshold"] == 0.1)
            rows.append(
                {
                    "dataset": dataset,
                    "sessions": sub["session"].n_unique(),
                    "transitions": sub.height - sub["session"].n_unique(),
                    "model": model.name,
                    "Hit@1": r.overall["Hit@1"],
                    "Hit@3": r.overall["Hit@3"],
                    "Hit@5": r.overall["Hit@5"],
                    "unseen": r.overall["unseen"],
                    "hit@t0.10": t10["hit rate"],
                    "ece": r.ece,
                }
            )
            print(f"{dataset} n={n:,} {model.name}: Hit@3={r.overall['Hit@3']:.3f} hit@t0.10={t10['hit rate']:.3f}", file=sys.stderr, flush=True)
    return rows


def table(rows: list[dict]) -> str:
    cols = ["sessions", "transitions", "model", "Hit@1", "Hit@3", "Hit@5", "unseen", "hit@t0.10", "ece"]
    out = ["| " + " | ".join(cols) + " |", "|" + "---|" * len(cols)]
    for r in rows:
        out.append(
            "| "
            + " | ".join(f"{r[c]:,}" if isinstance(r[c], int) else f"{r[c]:.3f}" if isinstance(r[c], float) else str(r[c]) for c in cols)
            + " |"
        )
    return "\n".join(out)


def main(names: list[str]) -> None:
    configs = {**PUBLIC, **PRIVATE}
    names = names or list(configs)
    results = {n: run(n, *configs[n]) for n in names}
    header = [
        "# Learning curves",
        "",
        "Exploratory. Prediction quality as the training data grows, with the most recent N sessions and a fixed evaluation set "
        "(validation split for public datasets). `hit@t0.10` = share of navigations hit when prefetching every candidate with "
        "calibrated probability ≥ 0.10 (gate 1a asks for 0.25). `unseen` = targets never seen in training (sure misses).",
    ]
    public = [l for n in names if n in PUBLIC for l in ["", f"## {n}", "", table(results[n])]]
    if public and set(PUBLIC) <= set(names):
        PUBLIC_OUT.write_text("\n".join(header + public) + "\n")
    everything = [l for n in names for l in ["", f"## {n}", "", table(results[n])]]
    PRIVATE_OUT.parent.mkdir(parents=True, exist_ok=True)
    PRIVATE_OUT.write_text("\n".join(header + everything) + "\n")
    print("\n".join(header + everything))


if __name__ == "__main__":
    main(sys.argv[1:])
