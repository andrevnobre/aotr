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


class Probs:
    """Fixed probabilities per current item."""

    name = "probs"
    scores_are_probabilities = True

    def __init__(self, table):
        self.table = table

    def params(self):
        return {}

    def fit(self, train):
        pass

    def predict(self, history, n):
        return self.table.get(history[-1], [])[:n]


# From 1: 2 (0.6), 3 (0.3). From 2: 4 (0.2). From 5: nothing.
PROBS = Probs({1: [(2, 0.6), (3, 0.3)], 2: [(4, 0.2)]})


def test_thresholds_render_only_confident_candidates():
    from aotr_research.evaluate import at_thresholds

    # cases: [1]→2 (rank 1), [1,2]→3 (rank 0), [1]→3 (rank 2), [5]→1 (no preds)
    test = steps({1: [1, 2, 3], 2: [1, 3], 3: [5, 1]})
    cases = run_cases(PROBS, test, {1, 2, 3, 4, 5})
    t = {r["threshold"]: r for r in at_thresholds(cases, (0.1, 0.25, 0.5, 0.9))}
    # t=0.1: renders 2 + 1 + 2 + 0 = 5; hits: case 1 and case 3 → 2
    assert t[0.1]["speculation rate"] == 0.75
    assert t[0.1]["renders/case"] == pytest.approx(5 / 4)
    assert t[0.1]["hit rate"] == 0.5
    assert t[0.1]["precision"] == pytest.approx(2 / 5)
    # t=0.25: renders 2 + 0 + 2 = 4, same hits
    assert t[0.25]["speculation rate"] == 0.5
    assert t[0.25]["precision"] == 0.5
    # t=0.5: only item 2 from 1: renders 1 + 0 + 1 = 2, 1 hit
    assert t[0.5]["hit rate"] == 0.25
    assert t[0.5]["precision"] == 0.5
    # t=0.9: nothing rendered
    assert t[0.9]["speculation rate"] == 0.0
    assert math.isnan(t[0.9]["precision"])


def test_calibration_table_and_ece():
    from aotr_research.evaluate import calibration

    test = steps({1: [1, 2, 3], 2: [1, 3]})
    cases = run_cases(PROBS, test, {1, 2, 3, 4})
    rows, ece = calibration(cases, (0.0, 0.5, 1.0))
    # candidates: 0.6 hit, 0.3 miss | 0.2 miss | 0.6 miss, 0.3 hit
    low, high = rows
    assert low["candidates"] == 3 and low["observed"] == pytest.approx(1 / 3)
    assert low["predicted"] == pytest.approx(0.8 / 3)
    assert high["candidates"] == 2 and high["observed"] == 0.5 and high["predicted"] == 0.6
    assert ece == pytest.approx(3 / 5 * abs(0.8 / 3 - 1 / 3) + 2 / 5 * 0.1)


def test_report_includes_thresholds_only_for_probabilistic_models():
    test = steps({1: [1, 2, 3]})
    md = evaluate(PROBS, "toy", "valid", data=(TRAIN, test)).markdown()
    assert "**Steps 2+**" in md and "### Calibration" in md
    md = evaluate(Fixed([2]), "toy", "valid", data=(TRAIN, test)).markdown()
    assert "Skipped: this model's scores are not probabilities" in md


def test_isotonic_matches_note_03_example():
    from aotr_research.evaluate import Isotonic

    f = Isotonic().fit([0.1, 0.2, 0.3, 0.4], [0, 1, 0, 1])
    assert [f(x) for x in (0.1, 0.2, 0.3, 0.4)] == [0, 0.5, 0.5, 1]
    assert f(0.05) == 0 and f(0.9) == 1  # clamped outside the range


def test_isotonic_pools_equal_scores_and_violations():
    from aotr_research.evaluate import Isotonic

    f = Isotonic().fit([0.5, 0.5, 0.1, 0.1, 0.3], [1, 0, 1, 1, 0])
    # sorted: 0.1→(1,1), 0.3→0, 0.5→(1,0) → means 1, 0, 0.5 → pool all: 3/5
    assert f(0.1) == f(0.3) == f(0.5) == pytest.approx(0.6)


def test_calibration_keeps_ranking_and_does_not_see_its_own_fold():
    from aotr_research.evaluate import cross_fit

    # session 0 (even): [1]→2 hit at top (score 0.9); session 1 (odd): [1]→3, top 2 misses
    test = steps({0: [1, 2], 1: [1, 3]})
    cases = run_cases(Fixed([2, 9]), test, {1, 2, 3})
    out = cross_fit(cases)
    assert out["rank"].to_list() == cases["rank"].to_list()
    # each half is mapped with the other half's hit rate for the top score
    assert out["scores"].to_list()[0][0] == 0.0  # calibrated on session 1, where score 1.0 missed
    assert out["scores"].to_list()[1][0] == 1.0  # calibrated on session 0, where it hit


def test_test_split_calibrates_on_a_train_only_copy():
    test = steps({5: [1, 2]})
    model = Fixed([2])
    report = evaluate(model, "toy", "test", data=(TRAIN, test), calibrate=True, calibration_data=(TRAIN, steps({7: [1, 3]})))
    # on held-out valid, score 1.0 never hit → calibrated probability 0, so nothing is rendered at t = 0.05
    assert report.thresholds["All steps"][0]["speculation rate"] == 0.0
    assert report.overall["Hit@1"] == 1.0  # ranking metrics unaffected
    assert "train-only" in report.params["calibration"]
