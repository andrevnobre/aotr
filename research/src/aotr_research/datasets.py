"""Registry of the public datasets used in Phase 0, and where to fetch them.

Only the files we need are listed. For example, Diginetica's 870 MB search
query log is skipped: Phase 0 models product views, not search.
"""

from dataclasses import dataclass
from pathlib import Path

# Repo root / data. Raw files are never committed (see .gitignore).
DATA_DIR = Path(__file__).resolve().parents[3] / "data"


@dataclass(frozen=True)
class Dataset:
    name: str
    kaggle_ref: str
    files: tuple[str, ...]
    official: bool
    note: str

    @property
    def dir(self) -> Path:
        return DATA_DIR / self.name


DATASETS: dict[str, Dataset] = {
    d.name: d
    for d in [
        Dataset(
            name="retailrocket",
            kaggle_ref="retailrocket/ecommerce-dataset",
            files=("events.csv", "category_tree.csv"),
            official=True,
            note="Published by RetailRocket. Item properties (≈900 MB) are "
            "skipped for now; categoryid lives there and is fetched in a later step.",
        ),
        Dataset(
            name="yoochoose",
            kaggle_ref="chadgostopp/recsys-challenge-2015",
            files=("yoochoose-clicks.dat", "yoochoose-buys.dat", "dataset-README.txt"),
            official=False,
            note="Community mirror of the RecSys Challenge 2015 data; file names "
            "and sizes match the original release.",
        ),
        Dataset(
            name="diginetica",
            kaggle_ref="profalbusdumbledore/diginetica-dataset",
            files=(
                "train-item-views.csv",
                "train-purchases.csv",
                "products.csv",
                "product-categories.csv",
            ),
            official=False,
            note="Community mirror of the CIKM Cup 2016 data; file names match "
            "the original release.",
        ),
    ]
}
