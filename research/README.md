# research/

Phase 0 research code (Python, managed with [uv](https://docs.astral.sh/uv/)).

```sh
uv run python -m aotr_research.download             # fetch all datasets into ../data/
uv run python -m aotr_research.datacard retailrocket  # raw statistics for a data card
uv run python -m aotr_research.preprocess retailrocket  # sessions + train/valid/test into ../data/processed/
uv run python -m aotr_research.run retailrocket markov2 --grid beta1=2,5,10 beta2=1,2,5,10  # tune on validation
uv run pytest                                         # tests
```

Downloads need a Kaggle API token in `~/.kaggle/access_token` (or the `KAGGLE_API_TOKEN` environment variable).

Evaluation harness: `aotr_research.evaluate` (every-step, full-catalogue ranking, precision at confidence thresholds and calibration for probabilistic models, Markdown report). Models implement its `Model` protocol; reports go to `../data/reports/` and are not committed until the decision gate is frozen (#4).

Data cards: [`datasets/`](datasets/).
