"""Phase 0 baselines: popularity, and Markov chains of order 1 and 2.

All three give probabilities of the next item (scores_are_probabilities),
so the threshold and calibration tables of the harness apply.

Backoff is *smoothed*: a state's row is blended with the layer below it,

    P(y | x) = (count(x → y) + beta · P_lower(y)) / (count(x) + beta)

With no observations of x this is exactly the lower layer (plain backoff).
With few, the row is pulled toward the lower layer, which tames
"seen once, so 100%" rows. With many, the row dominates. `beta` acts like
a minimum support in counts, and is tuned on validation (study note 02,
sections 5 and 7). Unlike hard backoff, scores stay probabilities that
sum to 1 and change smoothly with evidence, which calibration needs.

Chains: popularity ← markov1 (current item) ← markov2 (previous, current).

Ties are broken by popularity, then by item id, so runs are reproducible.
"""

import json
from collections import Counter, defaultdict
from collections.abc import Sequence

import polars as pl


def transitions(train: pl.DataFrame) -> pl.DataFrame:
    """(prev2, prev, item) for every step after the first; prev2 is null at step 1."""
    return (
        train.sort("session", "step")
        .with_columns(
            prev=pl.col("item").shift(1).over("session"),
            prev2=pl.col("item").shift(2).over("session"),
        )
        .filter(pl.col("prev").is_not_null())
        .select("prev2", "prev", "item")
    )


class Popularity:
    """P(next = y): share of all transitions in training that land on y."""

    name = "popularity"
    scores_are_probabilities = True

    def params(self) -> dict[str, object]:
        return {}

    def fit(self, train: pl.DataFrame) -> None:
        counts = transitions(train).group_by("item").len()
        total = counts["len"].sum()
        ranked = counts.sort(["len", "item"], descending=[True, False])
        self.prob: dict[int, float] = {i: c / total for i, c in ranked.iter_rows()}
        self.ranked: list[tuple[int, float]] = list(self.prob.items())
        self._tiebreak = {item: r for r, item in enumerate(self.prob)}

    def tiebreak(self, item: int) -> tuple[int, int]:
        return (self._tiebreak.get(item, len(self._tiebreak)), item)

    def predict(self, history: Sequence[int], n: int) -> list[tuple[int, float]]:
        return self.ranked[:n]

    def diagnostics(self) -> dict[str, object]:
        return {"items with a probability": len(self.prob)}


def _blend(
    row: dict[int, int] | None, lower: list[tuple[int, float]], beta: float, n: int, pop: Popularity
) -> list[tuple[int, float]]:
    """Top n of (count(x→y) + beta·P_lower(y)) / (count(x) + beta).

    `lower` must hold the lower layer's top n (or more). An item outside
    both the row and that list scores at most beta·P_lower(y)/(…), which is
    no more than any listed lower item, so the top n is among the union."""
    if not row:
        return lower[:n]
    total = sum(row.values())
    lower_p = dict(lower)
    cands = set(row) | lower_p.keys()
    scored = [(y, (row.get(y, 0) + beta * lower_p.get(y, 0.0)) / (total + beta)) for y in cands]
    scored = [t for t in scored if t[1] > 0]  # probability 0 is not a prediction
    scored.sort(key=lambda t: (-t[1], *pop.tiebreak(t[0])))
    return scored[:n]


class Markov1:
    """First order: P(next | current item), smoothed toward popularity."""

    name = "markov1"
    scores_are_probabilities = True

    def __init__(self, beta: float = 2.0):
        self.beta = beta

    def params(self) -> dict[str, object]:
        return {"beta": self.beta}

    def fit(self, train: pl.DataFrame) -> None:
        self.pop = Popularity()
        self.pop.fit(train)
        self.rows: dict[int, dict[int, int]] = defaultdict(dict)
        for prev, item, c in transitions(train).group_by("prev", "item").len().iter_rows():
            self.rows[prev][item] = c
        self.used: Counter[str] = Counter()

    def predict_first(self, current: int, n: int) -> list[tuple[int, float]]:
        return _blend(self.rows.get(current), self.pop.ranked[:n], self.beta, n, self.pop)

    def predict(self, history: Sequence[int], n: int) -> list[tuple[int, float]]:
        self.used["markov1" if history[-1] in self.rows else "popularity"] += 1
        return self.predict_first(history[-1], n)

    def diagnostics(self) -> dict[str, object]:
        return _diagnostics(self.used, {"order-1 states": self.rows})


class Markov2:
    """Second order: P(next | previous, current), smoothed toward Markov1."""

    name = "markov2"
    scores_are_probabilities = True

    def __init__(self, beta1: float = 2.0, beta2: float = 2.0):
        self.beta1, self.beta2 = beta1, beta2

    def params(self) -> dict[str, object]:
        return {"beta1": self.beta1, "beta2": self.beta2}

    def fit(self, train: pl.DataFrame) -> None:
        self.m1 = Markov1(self.beta1)
        self.m1.fit(train)
        self.rows: dict[tuple[int, int], dict[int, int]] = defaultdict(dict)
        t = transitions(train).filter(pl.col("prev2").is_not_null())
        for prev2, prev, item, c in t.group_by("prev2", "prev", "item").len().iter_rows():
            self.rows[(prev2, prev)][item] = c
        self.used: Counter[str] = Counter()

    def predict(self, history: Sequence[int], n: int) -> list[tuple[int, float]]:
        lower = self.m1.predict_first(history[-1], n)
        state = tuple(history[-2:]) if len(history) >= 2 else None
        row = self.rows.get(state) if state else None
        if row:
            self.used["markov2"] += 1
        else:
            self.used["markov1" if history[-1] in self.m1.rows else "popularity"] += 1
        return _blend(row, lower, self.beta2, n, self.m1.pop)

    def diagnostics(self) -> dict[str, object]:
        return _diagnostics(self.used, {"order-1 states": self.m1.rows, "order-2 states": self.rows})


def _diagnostics(used: Counter[str], tables: dict[str, dict]) -> dict[str, object]:
    """Which layer had evidence for each prediction, and model size.

    Size is for the Phase 1 artifact: rows, stored transitions, and the
    bytes of a JSON file keeping the top 5 next items per state."""
    total = sum(used.values())
    out: dict[str, object] = {f"answered by {k}": f"{v / total:.1%}" for k, v in sorted(used.items())} if total else {}
    for label, rows in tables.items():
        top5 = {str(k): sorted(r, key=lambda y: -r[y])[:5] for k, r in rows.items()}
        out[label] = f"{len(rows):,} states, {sum(len(r) for r in rows.values()):,} transitions, top-5 JSON {len(json.dumps(top5)) / 1e6:.1f} MB"
    return out


class SessionKNN:
    """V-SKNN (study note 03): score items by the similarity of the past
    sessions that contain them.

    - candidates: training sessions sharing an item with the history; only
      the `m` most recent (by session end) are compared
    - similarity: weighted overlap / sqrt(|history| * |neighbour|), where a
      history item at position p of L weighs p / L (linear) or 1 (none)
    - the `k` most similar neighbours vote; an item's score is the sum of
      the similarities of the neighbours that contain it
    - the current page is never predicted (it is already loaded)
    - no neighbour → no prediction (coverage drops; no silent fallback)

    Scores are similarity sums, not probabilities: evaluate with calibration.
    """

    name = "sknn"
    scores_are_probabilities = False

    def __init__(self, k: int = 100, m: int = 1000, weighting: str = "linear"):
        self.k, self.m, self.weighting = int(k), int(m), weighting

    def params(self) -> dict[str, object]:
        return {"k": self.k, "m": self.m, "weighting": self.weighting}

    def fit(self, train: pl.DataFrame) -> None:
        self.pop = Popularity()
        self.pop.fit(train)
        sessions = train.group_by("session").agg(pl.col("item").unique(), end=pl.col("ts").max())
        # Newest first, so "the m most recent" is a prefix.
        sessions = sessions.sort(["end", "session"], descending=[True, True])
        self.items: list[frozenset[int]] = []
        self.index: dict[int, list[int]] = defaultdict(list)  # item → session positions, newest first
        for pos, (_, items, _) in enumerate(sessions.iter_rows()):
            self.items.append(frozenset(items))
            for it in items:
                self.index[it].append(pos)
        self.no_neighbours = 0
        self.calls = 0

    def _weights(self, history: Sequence[int]) -> dict[int, float]:
        n = len(history)
        w: dict[int, float] = {}
        for p, it in enumerate(history, start=1):
            w[it] = max(w.get(it, 0.0), p / n if self.weighting == "linear" else 1.0)
        return w

    def predict(self, history: Sequence[int], n: int) -> list[tuple[int, float]]:
        self.calls += 1
        w = self._weights(history)
        # The m most recent sessions sharing any item: merge the per-item lists
        # (each newest first) and keep the m smallest positions.
        cands: set[int] = set()
        for it in w:
            cands.update(self.index.get(it, ())[: self.m])
        if not cands:
            self.no_neighbours += 1
            return []
        recent = sorted(cands)[: self.m]
        norm_h = len(w) ** 0.5
        sims = []
        for pos in recent:
            items = self.items[pos]
            overlap = sum(wt for it, wt in w.items() if it in items)
            sims.append((overlap / (norm_h * len(items) ** 0.5), pos))
        sims.sort(key=lambda t: (-t[0], t[1]))
        scores: dict[int, float] = defaultdict(float)
        for sim, pos in sims[: self.k]:
            for it in self.items[pos]:
                scores[it] += sim
        scores.pop(history[-1], None)
        ranked = sorted(scores.items(), key=lambda t: (-t[1], *self.pop.tiebreak(t[0])))
        return ranked[:n]

    def diagnostics(self) -> dict[str, object]:
        return {
            "training sessions indexed": f"{len(self.items):,}",
            "predictions with no neighbour": f"{self.no_neighbours / self.calls:.1%}" if self.calls else "–",
        }


MODELS = {"popularity": Popularity, "markov1": Markov1, "markov2": Markov2, "sknn": SessionKNN}
