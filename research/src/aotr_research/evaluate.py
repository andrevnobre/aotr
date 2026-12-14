"""Evaluation harness: every-step next-item prediction, full-catalogue ranking.

A model implements the `Model` protocol: `fit` on training steps, then
`predict` the next item from a session's history. The harness turns every
test session `[A, B, C, D]` into the cases `[A] → B`, `[A, B] → C` and
`[A, B, C] → D`, asks the model for a ranked list at each one, and reports:

- Hit@k (k = 1, 3, 5): the true next item is in the top k
- MRR@5: mean of 1 / rank, 0 when outside the top 5
- coverage: share of cases where the model predicts anything at all
- waste@k: share of speculative renders never used, 1 - hits / renders,
  where renders = the predictions actually made (at most k per case)
- unseen: share of targets never seen in the training data (sure misses)

Each metric is a micro average (over cases) and a macro average (per
session, then across sessions). Breakdowns: position in the session
(1st prediction vs 2+), new vs returning visitor, and the outcome of the
target step (viewed only, added to cart, purchased). When an
item → category map is given, the same metrics are computed for the
category, ranking categories by the summed scores of the predicted items.

The `test` split trains on train + valid (the final model); the `valid`
split trains on train only, for tuning.
"""

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Protocol

import polars as pl

from aotr_research.datasets import DATA_DIR

KS = (1, 3, 5)
MRR_K = 5
# How many scored items to ask for. Top-5 is enough for item metrics; the
# deeper list feeds the category aggregation.
CANDIDATES = 100


class Model(Protocol):
    name: str

    def params(self) -> dict[str, object]: ...

    def fit(self, train: pl.DataFrame) -> None:
        """Train on steps with columns session, visitor, step, ts, item, ..."""

    def predict(self, history: Sequence[int], n: int) -> list[tuple[int, float]]:
        """Up to n (item, score) pairs, best first. Empty = no prediction."""


def load_split(dataset: str, split: str) -> pl.DataFrame:
    return pl.read_parquet(DATA_DIR / "processed" / dataset / f"{split}.parquet")


def train_and_test(dataset: str, split: str) -> tuple[pl.DataFrame, pl.DataFrame]:
    if split == "valid":
        return load_split(dataset, "train"), load_split(dataset, "valid")
    if split == "test":
        return pl.concat([load_split(dataset, "train"), load_split(dataset, "valid")]), load_split(dataset, "test")
    raise ValueError(f"split must be 'valid' or 'test', not {split!r}")


def _rank(ranked: Sequence[object], target: object, k: int) -> int:
    """1-based rank of target within the first k, 0 if absent."""
    for i, x in enumerate(ranked[:k], start=1):
        if x == target:
            return i
    return 0


def _categories(preds: list[tuple[int, float]], item_category: Mapping[int, object]) -> list[object]:
    scores: dict[object, float] = {}
    for item, score in preds:
        c = item_category.get(item)
        if c is not None:
            scores[c] = scores.get(c, 0.0) + score
    return sorted(scores, key=lambda c: -scores[c])


def run_cases(
    model: Model,
    test: pl.DataFrame,
    train_items: set[int],
    item_category: Mapping[int, object] | None = None,
) -> pl.DataFrame:
    """One row per test case: session, position, returning, outcome, unseen,
    n_preds, rank (item), and cat_rank / cat_n_preds when categories are given."""
    rows = []
    maxk = max(KS)
    sessions = test.sort("session", "step").group_by("session", maintain_order=True).agg(
        "item", "added_to_cart", "purchased", pl.col("returning").first()
    )
    for session, items, cart, bought, returning in sessions.iter_rows():
        for i in range(1, len(items)):
            target = items[i]
            preds = model.predict(items[:i], CANDIDATES)
            ranked = [item for item, _ in preds]
            row = {
                "session": session,
                "position": i,
                "returning": returning,
                "outcome": "purchased" if bought[i] else "added to cart" if cart[i] else "viewed only",
                "unseen": target not in train_items,
                "n_preds": min(len(ranked), maxk),
                "rank": _rank(ranked, target, maxk),
            }
            if item_category is not None:
                cats = _categories(preds, item_category)
                tc = item_category.get(target)
                row["cat_n_preds"] = min(len(cats), maxk)
                row["cat_rank"] = _rank(cats, tc, maxk) if tc is not None else 0
            rows.append(row)
    return pl.DataFrame(rows)


def _metric_exprs(rank: str, n_preds: str) -> list[pl.Expr]:
    r, n = pl.col(rank), pl.col(n_preds)
    exprs = [((r >= 1) & (r <= k)).cast(pl.Float64).alias(f"Hit@{k}") for k in KS]
    exprs.append(pl.when(r >= 1).then(1.0 / r).otherwise(0.0).alias(f"MRR@{MRR_K}"))
    exprs.append((n > 0).cast(pl.Float64).alias("coverage"))
    return exprs


def metrics(cases: pl.DataFrame, rank: str = "rank", n_preds: str = "n_preds") -> dict[str, float]:
    """Micro and macro averages for a set of cases."""
    if cases.height == 0:
        return {}
    per_case = cases.with_columns(_metric_exprs(rank, n_preds))
    names = [f"Hit@{k}" for k in KS] + [f"MRR@{MRR_K}", "coverage"]
    micro = per_case.select(pl.col(names).mean()).row(0, named=True)
    macro = per_case.group_by("session").agg(pl.col(names).mean()).select(pl.col(names).mean()).row(0, named=True)
    out: dict[str, float] = {"cases": cases.height, "sessions": cases["session"].n_unique()}
    for m in names:
        out[m] = micro[m]
        out[f"{m} (macro)"] = macro[m]
    r = cases[rank]
    for k in KS:
        renders = cases[n_preds].clip(upper_bound=k).sum()
        hits = ((r >= 1) & (r <= k)).sum()
        out[f"waste@{k}"] = 1 - hits / renders if renders else float("nan")
    if "unseen" in cases.columns:
        out["unseen"] = cases["unseen"].mean()
    return out


def _fmt(x: float) -> str:
    return "–" if x != x else f"{x:.3f}"  # NaN (no renders made) shows as a dash


@dataclass
class Report:
    dataset: str
    split: str
    model: str
    params: dict[str, object]
    overall: dict[str, float]
    breakdowns: dict[str, dict[str, dict[str, float]]] = field(default_factory=dict)
    category: dict[str, float] | None = None

    def markdown(self) -> str:
        cols = [f"Hit@{k}" for k in KS] + [f"MRR@{MRR_K}", "coverage"] + [f"waste@{k}" for k in KS] + ["unseen"]
        head = "| Slice | Cases | " + " | ".join(cols) + " |\n|---|---|" + "---|" * len(cols)

        def row(label: str, m: dict[str, float]) -> str:
            return f"| {label} | {m['cases']:,} | " + " | ".join(_fmt(m[c]) for c in cols) + " |"

        lines = [
            f"# {self.model} on {self.dataset} ({self.split})",
            "",
            f"Generated {datetime.now():%Y-%m-%d %H:%M}. Every-step evaluation, full-catalogue ranking. "
            f"Training data: {'train' if self.split == 'valid' else 'train + valid'}.",
            "",
            "**Model settings:** " + (", ".join(f"`{k}={v}`" for k, v in self.params.items()) or "none"),
            "",
            "## Overall",
            "",
            "| Average | " + " | ".join(cols[:5]) + " |\n|---|" + "---|" * 5,
            "| micro (per case) | " + " | ".join(f"{self.overall[c]:.3f}" for c in cols[:5]) + " |",
            "| macro (per session) | " + " | ".join(f"{self.overall[c + ' (macro)']:.3f}" for c in cols[:5]) + " |",
            "",
            f"{self.overall['cases']:,} cases in {self.overall['sessions']:,} sessions. "
            "Waste@1/3/5: " + " / ".join(_fmt(self.overall[f"waste@{k}"]) for k in KS) + ". "
            f"Targets unseen in training: {self.overall['unseen']:.1%} (counted as misses).",
        ]
        for title, slices in self.breakdowns.items():
            lines += ["", f"## By {title} (micro)", "", head]
            lines += [row(label, m) for label, m in slices.items() if m]
        lines += ["", "## Category", ""]
        if self.category:
            cc = [f"Hit@{k}" for k in KS] + [f"MRR@{MRR_K}", "coverage"]
            lines += [
                "Categories ranked by the summed scores of the predicted items (study note 01, option 1).",
                "",
                "| Average | " + " | ".join(cc) + " |\n|---|" + "---|" * len(cc),
                "| micro | " + " | ".join(f"{self.category[c]:.3f}" for c in cc) + " |",
                "| macro | " + " | ".join(f"{self.category[c + ' (macro)']:.3f}" for c in cc) + " |",
            ]
        else:
            lines.append("Not available: no item → category map for this dataset.")
        return "\n".join(lines) + "\n"


def evaluate(
    model: Model,
    dataset: str,
    split: str = "valid",
    item_category: Mapping[int, object] | None = None,
    data: tuple[pl.DataFrame, pl.DataFrame] | None = None,
) -> Report:
    """Fit the model and evaluate it. `data` overrides the (train, test)
    frames loaded from disk, for tests."""
    train, test = data if data is not None else train_and_test(dataset, split)
    model.fit(train)
    cases = run_cases(model, test, set(train["item"].unique().to_list()), item_category)

    def by(col: str, label: Callable[[object], str] = str) -> dict[str, dict[str, float]]:
        return {label(v): metrics(cases.filter(pl.col(col) == v)) for v in sorted(cases[col].unique().to_list())}

    first = cases.with_columns(pos=pl.when(pl.col("position") == 1).then(pl.lit("1st prediction")).otherwise(pl.lit("2+")))
    breakdowns = {
        "position in session": {p: metrics(first.filter(pl.col("pos") == p)) for p in ["1st prediction", "2+"]},
        "visitor": by("returning", lambda v: "returning" if v else "new"),
        "target outcome": {o: metrics(cases.filter(pl.col("outcome") == o)) for o in ["viewed only", "added to cart", "purchased"]},
    }
    category = metrics(cases, "cat_rank", "cat_n_preds") if item_category is not None else None
    return Report(dataset, split, model.name, model.params(), metrics(cases), breakdowns, category)


def write_report(report: Report, out_dir: Path | None = None) -> Path:
    out_dir = out_dir or DATA_DIR / "reports" / report.dataset
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"{report.model}-{report.split}.md"
    path.write_text(report.markdown())
    return path
