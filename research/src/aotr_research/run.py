"""Fit and evaluate Phase 0 models.

Usage:
    uv run python -m aotr_research.run retailrocket markov1 beta=5
    uv run python -m aotr_research.run retailrocket markov2 --grid beta1=1,2,5,10 beta2=1,2,5,10
    uv run python -m aotr_research.run retailrocket sknn --calibrate --grid k=50,100 m=500,1000

Runs on the validation split by default. `--test` evaluates the test
split (model retrained on train + valid). Per docs/decision-gate.md that
happens once, with settings chosen on validation, so --test refuses a grid.

--grid tries every combination. Among those with expected calibration
error <= 0.05 on validation (the gate's calibration rule), it picks the
highest hit rate at the prefetch threshold (t = 0.10, gate 1a), then
MRR@5. Without the calibration constraint the choice would reward
overconfident settings: lowering the smoothing raises the hit rate at a
fixed threshold only because the probabilities get inflated. The full report of
the best combination is written to data/reports/<dataset>/.

--sample N evaluates validation on N sessions drawn at random (fixed seed),
for tuning on large datasets (YOOCHOOSE). Not allowed with --test.

Item categories are loaded from data/processed/<dataset>/categories.parquet
when present, for the category metrics.

--calibrate maps scores to probabilities with isotonic regression,
cross-fitted on validation sessions (study note 03, section 7). Needed for
models whose scores are not probabilities (sknn).
"""

import itertools
import sys

import polars as pl

from aotr_research.datasets import DATA_DIR
from aotr_research.evaluate import evaluate, train_and_test, write_report
from aotr_research.models import MODELS

PREFETCH_T = 0.10
MAX_ECE = 0.05


def _value(x: str) -> object:
    try:
        return float(x)
    except ValueError:
        return x


def _parse(args: list[str]) -> dict[str, list[object]]:
    out = {}
    for a in args:
        k, v = a.split("=", 1)
        out[k] = [_value(x) for x in v.split(",")]
    return out


def gate_metric(report) -> tuple[float, float]:
    row = next((r for r in report.thresholds.get("All steps", []) if r["threshold"] == PREFETCH_T), None)
    return (row["hit rate"] if row else float("nan"), report.overall["MRR@5"])


def main(argv: list[str]) -> None:
    grid = "--grid" in argv
    calibrate = "--calibrate" in argv
    test = "--test" in argv
    sample = None
    if "--sample" in argv:
        i = argv.index("--sample")
        sample = int(argv[i + 1])
        del argv[i : i + 2]
    argv = [a for a in argv if a not in ("--grid", "--calibrate", "--test")]
    dataset, model_name, *rest = argv
    params = _parse(rest)
    combos = [dict(zip(params, vals)) for vals in itertools.product(*params.values())] if params else [{}]
    if not grid and len(combos) > 1:
        sys.exit("several values given: add --grid")
    if test and (grid or len(combos) > 1):
        sys.exit("--test runs one setting, chosen on validation: no grid")
    if test and sample:
        sys.exit("--test evaluates the whole test split: no --sample")
    split = "test" if test else "valid"
    train, held_out = train_and_test(dataset, split)
    if sample:
        keep = held_out["session"].unique().sort().sample(sample, seed=0)
        held_out = held_out.filter(pl.col("session").is_in(keep.implode()))
    data = (train, held_out)
    cat_file = DATA_DIR / "processed" / dataset / "categories.parquet"
    item_category = dict(pl.read_parquet(cat_file).iter_rows()) if cat_file.exists() else None
    results = []
    for combo in combos:
        report = evaluate(
            MODELS[model_name](**combo), dataset, split, item_category, data=data, calibrate=calibrate
        )
        hit, mrr = gate_metric(report)
        print(
            f"{model_name} {combo}: hit rate @ t={PREFETCH_T} = {hit:.4f}, MRR@5 = {mrr:.4f}, "
            f"Hit@3 = {report.overall['Hit@3']:.4f}, ECE = {report.ece:.4f}"
        )
        results.append(((report.ece <= MAX_ECE, hit, mrr), combo, report))
    best_key, best_combo, best = max(results, key=lambda r: r[0])
    if not best_key[0]:
        print(f"warning: no setting has ECE <= {MAX_ECE}; the best one is not calibrated")
    if grid:
        print(f"best: {best_combo}")
    print(f"report: {write_report(best)}")


if __name__ == "__main__":
    main(sys.argv[1:])
