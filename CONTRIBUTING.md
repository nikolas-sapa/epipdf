# Contributing to EpiPDF

EpiPDF is a verified dataset first and a dashboard second. Contributions are welcome, but the project has one rule that overrides all others:

> **No number enters the dataset without provenance.** Every figure must trace to a specific bulletin, a specific row, and ideally an independent corroborating source.

## Ways to contribute

### 1. Ground-truth anchors (highest value)

The verification engine validates extraction against hand-checked reference values in `data/groundtruth.json`. Five anchors exist; the trust model scales with more.

To add an anchor, open a PR editing `data/groundtruth.json` with:

```json
{
  "id": "country-disease-what-is-anchored",
  "country": "ISO3",
  "disease": "disease-name-as-written-in-bulletins",
  "metric": "one of the existing metric types",
  "expected": "the value you verified by hand",
  "source": {
    "bulletin": "oew-YYYY-wNN",
    "page": "printed page number",
    "corroboration": "an independent source — WHO DON, ministry sitrep, Africa CDC report — with URL"
  }
}
```

An anchor without both the bulletin reference **and** independent corroboration will be asked for revision in review. We verify the verifier; unsourced ground truth is just opinion.

### 2. Missing bulletins

Issue #14 tracks the 34 absent ISO weeks. If you locate a bulletin our acquisition missed, open an issue with the IRIS archive URL rather than emailing PDFs — the pipeline must acquire from the canonical source so provenance stays clean.

### 3. Parser improvements

The dual-parser architecture is deliberate: `extract.py` and `extract_positional.py` are independent implementations whose cell-level disagreement is a verification signal. If you improve one parser:

- do not copy logic from the other — independence is the point
- run `python3 -m unittest pipeline.test_build_data pipeline.test_verify` before pushing
- the Ghana regression must hold: peak exactly 7,098 cases / 51 deaths
- expect review to ask *what changed in the audit output*, not just whether tests pass

### 4. Frontend

The dashboard is dependency-free static HTML/JS/CSS by design — it must keep running as static files on GitHub Pages. No build step, no framework, no external CDN runtime dependencies.

## Process

1. Open an issue or comment on an existing one before large work — the roadmap milestone shows current direction
2. Branch, PR, CI must go green (tests, regression gates, byte-identity of the published dataset)
3. Reviews check provenance discipline first, code quality second
4. Data PRs that alter `outbreaks.json` must state the audit delta in the PR description: rows added/removed, agreement shift, new flags

## What we will not merge

- Anything that fabricates, interpolates, or smooths outbreak data. Missing weeks stay missing; dashes on the chart are honest absences, not bugs
- Evidence or citations without sources
- Dependencies that require a build step or server for the dashboard
