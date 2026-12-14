"""Download Phase 0 datasets from Kaggle into data/<name>/.

Usage:
    uv run python -m aotr_research.download            # all datasets
    uv run python -m aotr_research.download retailrocket

Needs a Kaggle API token in ~/.kaggle/access_token (or KAGGLE_API_TOKEN).
Files already present are skipped.
"""

import sys
import zipfile

from aotr_research.datasets import DATASETS, Dataset


def download(ds: Dataset) -> None:
    from kaggle.api.kaggle_api_extended import KaggleApi

    api = KaggleApi()
    api.authenticate()
    ds.dir.mkdir(parents=True, exist_ok=True)
    for f in ds.files:
        target = ds.dir / f
        if target.exists():
            print(f"[{ds.name}] {f}: already present, skipping")
            continue
        print(f"[{ds.name}] {f}: downloading…")
        api.dataset_download_file(ds.kaggle_ref, f, path=str(ds.dir), quiet=False)
        # Kaggle serves large files zipped as <file>.zip
        zipped = ds.dir / f"{f}.zip"
        if zipped.exists():
            with zipfile.ZipFile(zipped) as z:
                z.extractall(ds.dir)
            zipped.unlink()
        if not target.exists():
            raise RuntimeError(f"[{ds.name}] {f}: download finished but file is missing")


def main(argv: list[str]) -> None:
    names = argv or list(DATASETS)
    unknown = [n for n in names if n not in DATASETS]
    if unknown:
        sys.exit(f"unknown dataset(s): {', '.join(unknown)}. Known: {', '.join(DATASETS)}")
    for n in names:
        download(DATASETS[n])


if __name__ == "__main__":
    main(sys.argv[1:])
