# EpiPDF

**Africa's outbreak intelligence, liberated from PDFs — verified, structured, open.**

Every week, Africa CDC and WHO AFRO publish outbreak bulletins covering 55 countries — cholera, mpox, measles, and more. They are published only as PDFs, many of them image scans. There is no API, no structured dataset, no way to graph a single country's outbreak curve without hand-copying numbers from hundreds of documents.

EpiPDF is the missing data layer: an extraction + verification pipeline that turns those bulletins into a verified, provenance-tracked dataset, plus a public dashboard anyone can read.

**bulletins · 111**  
**cells verified · 27,138**  
**pass rate · 95.9%**

Built in 24 hours for the Blind Spot Hackathon 2026. Theme connection: *after the headlines* — cholera in Africa was headline news in 2022–23; coverage faded, but 2024 was worse (236,874 cases, 4,182 deaths) and the data the world needs remains locked in PDFs.

## Pipeline architecture

```mermaid
flowchart LR
    iris["WHO IRIS archive<br/>weekly outbreak bulletin PDFs"] --> acquisition["Acquisition<br/>enumerate, download, retain revisions"]
    acquisition --> extraction["Positional table extraction<br/>columns, wrapped rows, row provenance"]
    extraction --> verify{"Verification engine"}

    verify --> arithmetic["Arithmetic<br/>deaths cannot exceed cases"]
    verify --> longitudinal["Longitudinal<br/>compare adjacent bulletin series"]
    verify --> dualparse["Dual-parse<br/>independent extractor agreement"]
    verify --> groundtruth["Ground truth<br/>hand-verified source figures"]
    verify --> livewho["Live WHO<br/>cholera dashboard cross-check"]

    arithmetic --> audit["Published audit ledger"]
    longitudinal --> audit
    dualparse --> audit
    groundtruth --> audit
    livewho --> audit

    audit --> exclusion["Exclude error-severity flagged rows<br/>disclose warning rows"]
    exclusion --> dataset["outbreaks.json<br/>country × disease × week series"]
    dataset --> dashboard["Static dashboard<br/>atlas, ledger, reconstruction, wire"]
```

## Ghana verification loop

```mermaid
flowchart TD
    pdf["Ghana cholera rows<br/>in weekly WHO AFRO PDFs"] --> extract["Positional extraction<br/>with bulletin, page, and row provenance"]
    extract --> series["Cumulative weekly series"]
    series --> arithmetic["Arithmetic validation"]
    arithmetic --> longitudinal["Longitudinal validation<br/>totals should not fall without a revision"]
    longitudinal -->|consistent| anchors["Ground-truth anchors<br/>hand-read peak + WHO cross-check"]
    longitudinal -->|drop, gap, or silence| inspect["Return to the source PDF<br/>inspect exact page, row, and columns"]
    inspect --> decision{"Extractor error,<br/>WHO revision, or unresolved row?"}
    decision -->|extractor error| reparse["Fix parser<br/>re-run the full corpus"]
    reparse --> series
    decision -->|true revision| record["Preserve as a revision in the audit"]
    decision -->|unresolved or error-severity| exclude["Exclude row and publish the exclusion"]
    record --> anchors
    exclude --> anchors
    anchors --> publish["Publish the Ghana curve<br/>with source-level audit trail"]
```

## Structure
- `pipeline/` — acquisition, extraction, verification, dataset build (Python)
- `web/` — static public dashboard
- `data/` — generated dataset (JSON/CSV) + audit reports
- `docs/` — methodology, evidence, sources

## Status
Work in progress — see commit history. Full documentation lands with the v1 dataset.
