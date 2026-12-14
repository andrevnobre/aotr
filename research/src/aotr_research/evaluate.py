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

Speculation needs more than a ranking: it must decide *whether* to
speculate at all (study note 04). A candidate is worth rendering only when
its probability is above a break-even value p*. So the harness also
reports, for a grid of thresholds t, what happens if we render every
candidate (up to 5) whose score is >= t: the share of steps where we
speculate, renders per step, hit rate and precision of renders. And a
calibration table: when the model says 0.3, is it right 30% of the time?
Both only mean something when the scores are probabilities; a model says
so with `scores_are_probabilities = True`.

With `calibrate=True`, scores are first mapped to probabilities by
isotonic regression on held-out predictions (study note 03, section 7):
on the valid split, cross-fitted over two halves of the sessions; on the
test split, fitted on a train-only copy of the model's predictions on
valid. The map is non-decreasing, so rankings (Hit@k, MRR) don't change.

The `test` split trains on train + valid (the final model); the `valid`
split trains on train only, for tuning.
"""

import copy
from bisect import bisect_left
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Protocol

import polars as pl

from aotr_research.datasets import DATA_DIR

KS = (1, 3, 5)
THRESHOLDS = (0.05, 0.1, 0.2, 0.3, 0.5, 0.65, 0.8)
CALIBRATION_BINS = (0.0, 0.05, 0.1, 0.2, 0.3, 0.5, 0.7, 0.9, 1.0)
MRR_K = 5
# How many scored items to ask for. Top-5 is enough for item metrics; the
# deeper list feeds the category aggregation.
CANDIDATES = 100


class Model(Protocol):
    name: str
    # True when predict() scores are probabilities of being the next item
    # (they sum to <= 1). Needed for the threshold and calibration tables.
    scores_are_probabilities: bool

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
    n_preds, rank (item), scores (of the top 5), and cat_rank / cat_n_preds when categories are given."""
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
                "scores": [score for _, score in preds[:maxk]],
            }
            if item_category is not None:
                cats = _categories(preds, item_category)
                tc = item_category.get(target)
                row["cat_n_preds"] = min(len(cats), maxk)
                # Targets without a category are left out of the category metrics.
                row["cat_rank"] = _rank(cats, tc, maxk) if tc is not None else None
            rows.append(row)
    return pl.DataFrame(rows, infer_schema_length=None)  # early rows may hold None (unknown visitor or category)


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


def at_thresholds(cases: pl.DataFrame, thresholds: Sequence[float] = THRESHOLDS) -> list[dict[str, float]]:
    """For each threshold t, render every top-5 candidate with score >= t.

    speculation rate: share of cases with at least one render
    renders/case:     mean renders over all cases
    hit rate:         share of all cases where the target was rendered
    precision:        hits / renders (1 - waste)
    """
    out = []
    n = cases.height
    for t in thresholds:
        # Scores are sorted best first, so the candidates kept are a prefix of length m.
        df = cases.select(
            m=pl.col("scores").list.eval((pl.element() >= t).cast(pl.Int32)).list.sum().fill_null(0),
            rank=pl.col("rank"),
        )
        renders = df["m"].sum()
        hits = ((df["rank"] >= 1) & (df["rank"] <= df["m"])).sum()
        out.append(
            {
                "threshold": t,
                "speculation rate": (df["m"] > 0).sum() / n if n else float("nan"),
                "renders/case": renders / n if n else float("nan"),
                "hit rate": hits / n if n else float("nan"),
                "precision": hits / renders if renders else float("nan"),
            }
        )
    return out


def calibration(cases: pl.DataFrame, bins: Sequence[float] = CALIBRATION_BINS) -> tuple[list[dict[str, float]], float]:
    """Reliability table over all top-5 candidates: mean predicted score vs
    observed hit frequency per score bin, plus the expected calibration
    error (ECE: bin gap weighted by the bin's share of candidates)."""
    cand = _candidates(cases)
    rows, ece = [], 0.0
    total = cand.height
    for lo, hi in zip(bins, bins[1:]):
        upper = pl.col("scores") <= hi if hi == bins[-1] else pl.col("scores") < hi
        b = cand.filter((pl.col("scores") >= lo) & upper)
        if b.height == 0:
            continue
        pred, obs = b["scores"].mean(), b["hit"].mean()
        rows.append({"bin": f"[{lo:g}, {hi:g}{']' if hi == bins[-1] else ')'}", "candidates": b.height, "predicted": pred, "observed": obs})
        ece += b.height / total * abs(pred - obs)
    return rows, (ece if total else float("nan"))


def _candidates(cases: pl.DataFrame) -> pl.DataFrame:
    """One row per top-5 candidate: its score and whether it was the target."""
    return (
        cases.select("rank", "scores")
        .with_columns(pos=pl.int_ranges(1, pl.col("scores").list.len() + 1))
        .explode("scores", "pos")
        .drop_nulls("scores")
        .with_columns(hit=(pl.col("pos") == pl.col("rank")).cast(pl.Float64))
    )


class Isotonic:
    """Non-decreasing step function from score to probability, fitted by
    pool adjacent violators (study note 03, section 7)."""

    def fit(self, scores: Sequence[float], hits: Sequence[float]) -> "Isotonic":
        # blocks of [sum of hits, count, highest score], merged while not increasing
        blocks: list[list[float]] = []
        for x, y in sorted(zip(scores, hits)):
            if blocks and blocks[-1][2] == x:  # equal scores always share a block
                blocks[-1][0] += y
                blocks[-1][1] += 1
            else:
                blocks.append([y, 1, x])
            while len(blocks) > 1 and blocks[-2][0] / blocks[-2][1] >= blocks[-1][0] / blocks[-1][1]:
                y2, n2, x2 = blocks.pop()
                blocks[-1][0] += y2
                blocks[-1][1] += n2
                blocks[-1][2] = x2
        self.upper = [b[2] for b in blocks]
        self.value = [b[0] / b[1] for b in blocks]
        return self

    def __call__(self, x: float) -> float:
        return self.value[min(bisect_left(self.upper, x), len(self.value) - 1)]


def fit_calibrator(cases: pl.DataFrame) -> Isotonic:
    c = _candidates(cases)
    return Isotonic().fit(c["scores"].to_list(), c["hit"].to_list())


def apply_calibrator(cases: pl.DataFrame, f: Isotonic) -> pl.DataFrame:
    return cases.with_columns(
        scores=pl.Series([[f(x) for x in row] for row in cases["scores"].to_list()], dtype=pl.List(pl.Float64))
    )


def cross_fit(cases: pl.DataFrame) -> pl.DataFrame:
    """Calibrate each half of the sessions with a map fitted on the other half."""
    # Numeric ids split by parity (as in Phase 0); text ids (e.g. UUIDs) by a fixed hash.
    key = pl.col("session") if cases["session"].dtype.is_numeric() else pl.col("session").hash(seed=0)
    fold = (key % 2) == 0
    a, b = cases.filter(fold), cases.filter(~fold)
    return pl.concat([apply_calibrator(a, fit_calibrator(b)), apply_calibrator(b, fit_calibrator(a))]).sort(
        "session", "position"
    )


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
    probabilistic: bool = False
    thresholds: dict[str, list[dict[str, float]]] = field(default_factory=dict)
    calibration: list[dict[str, float]] = field(default_factory=list)
    ece: float = float("nan")
    diagnostics: dict[str, object] = field(default_factory=dict)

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
        if self.diagnostics:
            lines += ["", "## Model diagnostics", ""] + [f"- {k}: {v}" for k, v in self.diagnostics.items()]
        lines += ["", "## Speculating above a confidence threshold", ""]
        if not self.probabilistic:
            lines.append(
                "Skipped: this model's scores are not probabilities. Calibrate them on validation data first (study note 04)."
            )
        else:
            lines += [
                "Render every top-5 candidate whose probability is >= t. Hit rate is over all steps; "
                "precision is hits / renders (1 - waste).",
            ]
            tc = ["speculation rate", "renders/case", "hit rate", "precision"]
            for label, table in self.thresholds.items():
                lines += ["", f"**{label}**", "", "| t | " + " | ".join(tc) + " |\n|---|" + "---|" * len(tc)]
                lines += [f"| {r['threshold']:g} | " + " | ".join(_fmt(r[c]) for c in tc) + " |" for r in table]
            lines += [
                "",
                "### Calibration",
                "",
                f"All top-5 candidates, by predicted probability. Expected calibration error: {_fmt(self.ece)}.",
                "",
                "| Bin | Candidates | Mean predicted | Observed hit rate |\n|---|---|---|---|",
            ]
            lines += [f"| {r['bin']} | {r['candidates']:,} | {r['predicted']:.3f} | {r['observed']:.3f} |" for r in self.calibration]
        lines += ["", "## Category", ""]
        if self.category:
            cc = [f"Hit@{k}" for k in KS] + [f"MRR@{MRR_K}", "coverage"]
            lines += [
                "Categories ranked by the summed scores of the predicted items (study note 01, option 1). "
                f"Only cases whose target has a category: {self.category['cases']:,}.",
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
    calibrate: bool = False,
    calibration_data: tuple[pl.DataFrame, pl.DataFrame] | None = None,
) -> Report:
    """Fit the model and evaluate it. `data` overrides the (train, test)
    frames loaded from disk, and `calibration_data` the (train, valid)
    frames used to calibrate for the test split; both for tests."""
    train, test = data if data is not None else train_and_test(dataset, split)
    calibrator_model = copy.deepcopy(model) if calibrate and split == "test" else None
    model.fit(train)
    cases = run_cases(model, test, set(train["item"].unique().to_list()), item_category)
    if calibrate and split == "test":
        c_train, c_valid = calibration_data if calibration_data is not None else train_and_test(dataset, "valid")
        calibrator_model.fit(c_train)
        held_out = run_cases(calibrator_model, c_valid, set(c_train["item"].unique().to_list()))
        cases = apply_calibrator(cases, fit_calibrator(held_out))
        calibration_note = "isotonic, fitted on a train-only copy's predictions on valid"
    elif calibrate:
        cases = cross_fit(cases)
        calibration_note = "isotonic, cross-fitted over two halves of the valid sessions"

    def by(col: str, label: Callable[[object], str] = str) -> dict[str, dict[str, float]]:
        out = {label(v): metrics(cases.filter(pl.col(col) == v)) for v in sorted(cases[col].drop_nulls().unique().to_list())}
        unknown = cases.filter(pl.col(col).is_null())
        if unknown.height:
            out["unknown"] = metrics(unknown)
        return out

    first = cases.with_columns(pos=pl.when(pl.col("position") == 1).then(pl.lit("1st prediction")).otherwise(pl.lit("2+")))
    breakdowns = {
        "position in session": {p: metrics(first.filter(pl.col("pos") == p)) for p in ["1st prediction", "2+"]},
        "visitor": by("returning", lambda v: "returning" if v else "new"),
        "target outcome": {o: metrics(cases.filter(pl.col("outcome") == o)) for o in ["viewed only", "added to cart", "purchased"]},
    }
    category = (
        metrics(cases.filter(pl.col("cat_rank").is_not_null()), "cat_rank", "cat_n_preds")
        if item_category is not None
        else None
    )
    params = dict(model.params())
    if calibrate:
        params["calibration"] = calibration_note
    report = Report(dataset, split, model.name, params, metrics(cases), breakdowns, category)
    if hasattr(model, "diagnostics"):
        report.diagnostics = model.diagnostics()
    if calibrate or getattr(model, "scores_are_probabilities", False):
        report.probabilistic = True
        report.thresholds = {
            "All steps": at_thresholds(cases),
            "Steps 2+": at_thresholds(cases.filter(pl.col("position") >= 2)),
        }
        report.calibration, report.ece = calibration(cases)
    return report


def write_report(report: Report, out_dir: Path | None = None) -> Path:
    out_dir = out_dir or DATA_DIR / "reports" / report.dataset
    out_dir.mkdir(parents=True, exist_ok=True)
    suffix = "-calibrated" if "calibration" in report.params else ""
    path = out_dir / f"{report.model}-{report.split}{suffix}.md"
    path.write_text(report.markdown())
    return path
