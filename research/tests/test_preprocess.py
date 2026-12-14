from datetime import datetime, timedelta

import polars as pl

from aotr_research.preprocess import (
    drop_consecutive_duplicates,
    number_steps,
    sessionize,
    session_length_filter,
    temporal_split,
    to_steps,
)

T0 = datetime(2015, 6, 1, 10, 0)


def events(rows):
    """rows: (visitor, minutes after T0, item, event)"""
    return pl.DataFrame(
        {
            "visitor": [r[0] for r in rows],
            "ts": [T0 + timedelta(minutes=r[1]) for r in rows],
            "item": [r[2] for r in rows],
            "event": [r[3] for r in rows],
        }
    )


def pipeline(rows):
    return number_steps(drop_consecutive_duplicates(to_steps(sessionize(events(rows)))[0]))


def test_gap_over_30_minutes_starts_a_new_session():
    df = sessionize(events([(1, 0, 10, "view"), (1, 30, 11, "view"), (1, 61, 12, "view"), (2, 0, 10, "view")]))
    assert df["session"].to_list() == [0, 0, 1, 2]
    assert df["returning"].to_list() == [False, False, True, False]


def test_action_flags_the_latest_of_several_views():
    out = pipeline([(1, 0, 10, "view"), (1, 1, 11, "view"), (1, 2, 10, "view"), (1, 3, 10, "addtocart")])
    assert out["added_to_cart"].to_list() == [False, False, True]


def test_actions_become_flags_on_the_latest_view_of_the_same_item():
    out = pipeline(
        [
            (1, 0, 10, "view"),
            (1, 0, 10, "addtocart"),  # same timestamp: view sorts first
            (1, 1, 11, "view"),
            (1, 2, 10, "transaction"),  # after viewing 11: still flags the view of 10
            (1, 3, 12, "view"),
            (1, 4, 12, "transaction"),
        ]
    )
    assert out["item"].to_list() == [10, 11, 12]
    assert out["added_to_cart"].to_list() == [True, False, False]
    assert out["purchased"].to_list() == [True, False, True]
    _, orphaned = to_steps(sessionize(events([(1, 0, 10, "addtocart"), (1, 1, 10, "view"), (1, 2, 11, "transaction")])))
    assert orphaned == 2


def test_consecutive_duplicates_are_merged_but_returns_are_kept():
    out = pipeline(
        [
            (1, 0, 10, "view"),
            (1, 1, 10, "view"),
            (1, 1, 10, "addtocart"),
            (1, 2, 11, "view"),
            (1, 3, 10, "view"),
        ]
    )
    assert out["item"].to_list() == [10, 11, 10]
    assert out["step"].to_list() == [0, 1, 2]
    assert out["ts"][0] == T0  # first view of the run is kept
    assert out["added_to_cart"].to_list() == [True, False, False]


def test_duplicates_do_not_merge_across_sessions():
    out = pipeline([(1, 0, 10, "view"), (1, 90, 10, "view")])
    assert out["session"].to_list() == [0, 1]


def test_length_filter():
    out = pipeline([(1, 0, 10, "view"), (1, 1, 11, "view"), (2, 0, 10, "view")])
    assert session_length_filter(out, 2, 100)["session"].unique().to_list() == [0]


def test_split_assigns_sessions_by_start_time():
    rows = [(1, 0, 10, "view"), (1, 1, 11, "view")]  # train
    # session starting 1 min before the valid cut, ending after it: stays in train
    day = 24 * 60
    end = 20 * day
    rows += [(2, end - 14 * day - 1, 10, "view"), (2, end - 14 * day + 5, 11, "view")]
    rows += [(3, end - 7 * day, 10, "view"), (3, end - 7 * day + 1, 11, "view")]  # test (on the cut)
    rows += [(4, end - 1, 10, "view"), (4, end, 11, "view")]  # test, sets the end
    train, valid, test, _ = temporal_split(pipeline(rows))
    assert train["visitor"].unique().sort().to_list() == [1, 2]
    assert valid.height == 0
    assert test["visitor"].unique().sort().to_list() == [3, 4]
