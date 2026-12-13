# EpiPDF

[Explore the Africa outbreak atlas](https://nikolas-sapa.github.io/epipdf/)

EpiPDF reconstructs outbreak histories from WHO Africa’s weekly PDF bulletins. Select a country and disease, compare reports, inspect the underlying extraction, or download the series as CSV.

## Current snapshot

- 111 bulletin files in the audit. 110 contribute to the displayed series.
- 47 countries, 265 country–disease series and 8,556 weekly observations.
- 27,138 numeric cells audited. 11,590 of 12,082 rows passed arithmetic checks (95.9%).
- 268 distinct rows with arithmetic errors excluded before assembling the series. Other warnings can remain.
- The parsers agree on 56.75% of comparable fields. The five manual reference checks cover ranges and presence. The live WHO comparison was skipped.

First reported totals are baselines, not new cases. “Cases added” is the positive change since the previous available report. Earlier infections can appear in a later bulletin. Cumulative charts carry the last reported total forward as a dashed visual cue when no new report is available; those dashed sections are not additional observations. Incremental values are never interpolated. Check the [audit](web/data/audit.json) and original reports before drawing conclusions.

Built for the Blind Spot Hackathon 2026 · *After the headlines*.

## Pipeline architecture

```mermaid
flowchart LR
    iris["WHO IRIS archive<br/>weekly outbreak bulletin PDFs"] --> acquisition["Acquisition<br/>enumerate, download, retain revisions"]
    acquisition --> extraction["Positional table extraction<br/>columns, wrapped rows, row provenance"]
    extraction --> verify{"Verification engine"}

    verify --> arithmetic["Arithmetic<br/>deaths cannot exceed cases"]
    verify --> longitudinal["Longitudinal<br/>compare adjacent bulletin series"]
    verify --> dualparse["Dual-parse<br/>independent extractor agreement"]
    verify --> groundtruth["Manual reference checks"]
    verify --> livewho["Optional WHO comparison<br/>skipped in this snapshot"]

    arithmetic --> audit["Published audit ledger"]
    longitudinal --> audit
    dualparse --> audit
    groundtruth --> audit
    livewho --> audit

    audit --> exclusion["Exclude rows with arithmetic errors<br/>retain warnings in the audit"]
    exclusion --> dataset["outbreaks.json<br/>country × disease × week series"]
    dataset --> dashboard["Static dashboard<br/>atlas, ledger, reconstruction, wire"]
```

## Checking the published data

Run `python3 -m unittest pipeline.test_build_data` from the repository root. The tests check the exclusion rule and compare published observations with retained extraction rows. These checks cannot validate the original extraction against the PDFs.

## Structure
- `pipeline/` — acquisition, extraction, verification, dataset build (Python)
- `web/` — static public dashboard
- `data/` — generated dataset (JSON/CSV) + audit reports
- `docs/` — methodology, evidence, sources

## Status
Work in progress — see commit history. Full documentation lands with the v1 dataset.
