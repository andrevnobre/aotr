from datetime import datetime, timedelta

import polars as pl
import pytest

from aotr_research.models import Markov1, Markov2, Popularity

T0 = datetime(2015, 6, 1)


def train(*sessions):
    rows = []
    for s, items in enumerate(sessions):
        for i, item in enumerate(items):
            rows.append({"session": s, "step": i, "ts": T0 + timedelta(minutes=i), "item": item})
    return pl.DataFrame(rows)


# Note 02, section 3: A=1, B=2, C=3, D=4
NOTE02 = train([1, 2, 3], [1, 2, 4], [1, 3], [2, 3], [1, 2, 3])


def test_popularity_counts_transition_targets():
    m = Popularity()
    m.fit(NOTE02)
    # targets: 2,3 | 2,4 | 3 | 3 | 2,3  → 3: 4, 2: 3, 4: 1 (of 8)
    assert m.predict([9], 5) == [(3, 0.5), (2, 0.375), (4, 0.125)]


def test_markov1_without_smoothing_matches_note_02():
    m = Markov1(beta=0.0)
    m.fit(NOTE02)
    assert m.predict([1], 5) == [(2, 0.75), (3, 0.25)]
    assert m.predict([2], 5) == [(3, 0.75), (4, 0.25)]


def test_markov1_smoothing_and_backoff():
    m = Markov1(beta=4.0)
    m.fit(NOTE02)
    # row 1: {2: 3, 3: 1}, total 4; pop: 3 .5, 2 .375, 4 .125
    p = dict(m.predict([1], 5))
    assert p[2] == pytest.approx((3 + 4 * 0.375) / 8)
    assert p[3] == pytest.approx((1 + 4 * 0.5) / 8)
    assert p[4] == pytest.approx(4 * 0.125 / 8)
    assert sum(p.values()) == pytest.approx(1.0)
    # unseen item: pure popularity
    assert m.predict([99], 2) == [(3, 0.5), (2, 0.375)]
    assert m.diagnostics()["answered by popularity"] == "50.0%"


def test_markov2_uses_two_steps_and_backs_off():
    # after 1→2 comes 3; after 5→2 comes 4; markov1 from 2 is 50/50
    m = Markov2(beta1=0.0, beta2=0.0)
    m.fit(train([1, 2, 3], [5, 2, 4]))
    assert m.predict([1, 2], 2) == [(3, 1.0)]
    assert m.predict([5, 2], 2) == [(4, 1.0)]
    # unseen pair: markov1 from 2; tie broken by popularity, then item id
    assert m.predict([7, 2], 2) == [(3, 0.5), (4, 0.5)]
    # single item history: markov1
    assert m.predict([1], 2) == [(2, 1.0)]


def test_ties_are_deterministic():
    m = Markov1(beta=0.0)
    m.fit(train([1, 8], [1, 7], [6, 8]))
    # from 1: 7 and 8 tie at 0.5; 8 is more popular overall
    assert [i for i, _ in m.predict([1], 2)] == [8, 7]


def test_sknn_note_03_example():
    from aotr_research.models import SessionKNN

    # A=1 B=2 C=3 D=4 E=5 F=6 G=7 X=8 Y=9; sessions n1..n4 from note 03
    m = SessionKNN(k=2, m=100, weighting="none")
    m.fit(train([1, 3, 4], [2, 3, 5, 6], [1, 7], [8, 9]))
    preds = dict(m.predict([1, 2, 3], 10))
    # neighbours n1 (0.67) and n2 (0.58); history items 1, 2 are scored too, the current page 3 is not
    assert 3 not in preds
    assert preds[4] == pytest.approx(2 / 3)
    assert preds[5] == preds[6] == pytest.approx(2 / (3 * 4) ** 0.5)
    assert 7 not in preds  # n3 is not among the 2 nearest


def test_sknn_linear_weights_favour_recent_pages():
    from aotr_research.models import SessionKNN

    m = SessionKNN(k=1, m=100, weighting="linear")
    m.fit(train([1, 10], [3, 30]))
    # history [1, 2, 3]: sharing the current page 3 beats sharing the first page 1
    assert m.predict([1, 2, 3], 1)[0][0] == 30


def test_sknn_sample_keeps_most_recent_sessions():
    from aotr_research.models import SessionKNN

    m = SessionKNN(k=10, m=1, weighting="none")
    m.fit(train([1, 10], [1, 20, 21]))  # the second session ends later
    assert [i for i, _ in m.predict([1], 5)] == [20, 21]


def test_sknn_no_neighbour_means_no_prediction():
    from aotr_research.models import SessionKNN

    m = SessionKNN()
    m.fit(train([1, 2]))
    assert m.predict([99], 5) == []
    assert m.diagnostics()["predictions with no neighbour"] == "100.0%"
