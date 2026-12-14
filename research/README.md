# research/

Phase 0 research code (Python, managed with [uv](https://docs.astral.sh/uv/)).

```sh
uv run python -m aotr_research.download             # fetch all datasets into ../data/
uv run python -m aotr_research.datacard retailrocket  # raw statistics for a data card
uv run python -m aotr_research.preprocess retailrocket  # sessions + train/valid/test into ../data/processed/
uv run pytest                                         # tests
```

Downloads need a Kaggle API token in `~/.kaggle/access_token` (or the `KAGGLE_API_TOKEN` environment variable).

Data cards: [`datasets/`](datasets/).
