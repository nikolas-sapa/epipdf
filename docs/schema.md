# Dataset schema — `outbreaks.json`

Version: informally v1 (see #21 for the versioning plan). This document is the contract; changes to the structure are breaking changes and must be documented here first.

## Top level

```json
{
  "generated": "ISO-8601 timestamp of the build",
  "countries": [ Country ]
}
```

## Country

```json
{
  "iso3": "GHA",
  "name": "Ghana",
  "diseases": [ Series ]
}
```

## Series (one per country × disease)

```json
{
  "disease": "cholera",
  "weeks": [ Observation ]
}
```

Disease names are lowercase normalized forms (`cholera`, `ebola`, `mpox`, `covid-19`, …). Normalization maps bulletin event names — including variant names such as "Bundibugyo virus disease" → `ebola` — and is defined in `pipeline/build_data.py`.

## Observation

```json
{
  "week": "2025-W17",
  "cases_new": 12,
  "cases_cum": 7098,
  "deaths_new": 0,
  "deaths_cum": 51,
  "sources": [{ "bulletin": "oew-2025-w17", "page": 10 }]
}
```

### Semantics — read this before analyzing anything

- **`week`** is the ISO week of the *bulletin*, not necessarily the epidemiological week of onset.
- **`cases_new` / `deaths_new`** is the increase since the **previous available report for that series** — not proven incidence in that single week. After a reporting gap it spans multiple weeks.
- **The first retained report of a series has `cases_new: null` and `deaths_new: null`.** Baseline totals are not incidence; treating them as such manufactures phantom outbreak weeks. This is a deliberate correctness decision.
- **Missing weeks are absent.** No interpolation, no synthetic rows. If a country stopped reporting, the series simply has no observations — the gap is the data. The dashboard may visually carry forward cumulative values with dashed "No new report" connectors, but those exist only in the presentation layer, never in this file.
- **`cases_cum` can decrease** between observations. Downward revisions happen (e.g. Ghana cholera 7,098 → 7,086 over a silence). Both figures are retained as printed; the audit ledger flags revisions rather than hiding them.
- **`sources[].page`** is the printed page number when known, `null` otherwise.
- Rows that fail arithmetic validation (e.g. deaths exceeding total cases) are **excluded before series construction** and accounted in `data/audit.json` — 268 rows in the current snapshot. They are never silently dropped: the audit is published alongside the data.

## Audit companion — `audit.json`

Every build emits `data/audit.json` (copied byte-identically to `web/data/`) with per-check results: arithmetic pass/fail counts, longitudinal transitions and revision flags, dual-parse agreement, ground-truth validation including live WHO cross-check status, and the full silence inventory. If a number in `outbreaks.json` matters to you, its audit context is one file away.
