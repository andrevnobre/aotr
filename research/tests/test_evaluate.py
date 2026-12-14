import math
from datetime import datetime, timedelta

import polars as pl
import pytest

from aotr_research.evaluate import evaluate, metrics, run_cases

T0 = datetime(2015, 6, 1)


def steps(sessions, returning=(), cart=(), bought=()):
    """sessions: {session id: [items]}; flags given as {(session, step)}."""
    rows = []
    for s, items in sessions.items():
        for i, item in enumerate(items):
            rows.append(
                {
                    "session": s,
                    "visitor": s,
                    "step": i,
                    "ts": T0 + timedelta(minutes=i),
                    "item": item,
                    "added_to_cart": (s, i) in cart,
                    "purchased": (s, i) in bought,
                    "returning": s in returning,
                }
            )
    return pl.DataFrame(rows)


class Fixed:
    """Always predicts the same ranked list."""

    name = "fixed"

    def __init__(self, items):
        self.items = items

    def params(self):
        return {"items": self.items}

    def fit(self, train):
        self.fitted_on = train.height

    def predict(self, history, n):
        return [(item, 1.0 / (i + 1)) for i, item in enumerate(self.items[:n])]


class Silent(Fixed):
    """Predicts nothing after item 9."""

    name = "silent"

    def predict(self, history, n):
        return [] if history[-1] == 9 else super().predict(history, n)


TRAIN = steps({100: [1, 2, 3]})


def test_every_step_cases_and_ranks():
    test = steps({1: [1, 2, 3, 4]})  # cases: [1]→2, [1,2]→3, [1,2,3]→4
    cases = run_cases(Fixed([3, 7, 2]), test, {1, 2, 3})
    assert cases["position"].to_list() == [1, 2, 3]
    assert cases["rank"].to_list() == [3, 1, 0]
    assert cases["unseen"].to_list() == [False, False, True]


def test_metrics_micro_macro_and_waste():
    # session 1: [1]→2 rank 3, [1,2]→3 rank 1 ; session 2: [5]→6 miss
    test = steps({1: [1, 2, 3], 2: [5, 6]})
    m = metrics(run_cases(Fixed([3, 7, 2]), test, {1, 2, 3, 5, 6}))
    assert m["cases"] == 3 and m["sessions"] == 2
    assert m["Hit@1"] == pytest.approx(1 / 3)
    assert m["Hit@3"] == pytest.approx(2 / 3)
    assert m["MRR@5"] == pytest.approx((1 / 3 + 1 + 0) / 3)
    # macro: session 1 Hit@1 = 0.5, session 2 = 0
    assert m["Hit@1 (macro)"] == pytest.approx(0.25)
    assert m["Hit@3 (macro)"] == pytest.approx(0.5)
    # 3 predictions per case: k=1 → 3 renders, 1 hit; k=3 → 9 renders, 2 hits
    assert m["waste@1"] == pytest.approx(2 / 3)
    assert m["waste@3"] == pytest.approx(7 / 9)
    assert m["waste@5"] == pytest.approx(7 / 9)  # only 3 predictions exist: renders capped
    assert m["coverage"] == 1.0


def test_no_prediction_lowers_coverage_and_makes_no_renders():
    test = steps({1: [9, 3], 2: [1, 3]})
    m = metrics(run_cases(Silent([3]), test, {1, 3, 9}))
    assert m["coverage"] == 0.5
    assert m["Hit@1"] == 0.5
    assert m["waste@1"] == 0.0  # one render, used


def test_category_ranks_by_summed_item_scores():
    # items 10, 11 in category "a"; 12 in "b". Scores: 12 → 1, 10 → 0.5, 11 → 0.33 → a = 0.83 < b = 1
    cats = {10: "a", 11: "a", 12: "b", 13: "a"}
    test = steps({1: [1, 13]})
    cases = run_cases(Fixed([12, 10, 11]), test, {1}, cats)
    assert cases["rank"].to_list() == [0]
    assert cases["cat_rank"].to_list() == [2]
    cases = run_cases(Fixed([12, 10, 11, 13]), test, {1}, cats)  # a = 0.5+0.33+0.25 > 1
    assert cases["cat_rank"].to_list() == [1]


def test_evaluate_report_breakdowns():
    test = steps({1: [1, 2, 3], 2: [1, 2]}, returning={2}, cart={(1, 2)}, bought={(2, 1)})
    model = Fixed([2, 3])
    report = evaluate(model, "toy", "valid", data=(TRAIN, test))
    assert model.fitted_on == TRAIN.height
    b = report.breakdowns
    assert b["position in session"]["1st prediction"]["cases"] == 2
    assert b["position in session"]["2+"]["Hit@1"] == 0.0  # [1,2]→3, predicted 2 first
    assert b["visitor"]["returning"]["Hit@1"] == 1.0
    assert b["target outcome"]["added to cart"]["cases"] == 1
    assert b["target outcome"]["purchased"]["Hit@1"] == 1.0
    md = report.markdown()
    assert "## By target outcome" in md and "Not available" in md
    assert not math.isnan(report.overall["waste@3"])
