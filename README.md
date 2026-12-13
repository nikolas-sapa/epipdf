<p align="center">
  <img src="web/mark.svg" width="72" height="72" alt="EpiPDF logo" />
</p>

<h1 align="center">EpiPDF</h1>

<p align="center"><strong>Africa's outbreak record, rebuilt from PDF tables — with every number traceable to its bulletin row.</strong></p>

<p align="center">
  <a href="https://nikolas-sapa.github.io/epipdf/"><img alt="Live atlas" src="https://img.shields.io/badge/live-atlas-9c3d1f?style=flat-square" /></a>
  <img alt="Bulletins" src="https://img.shields.io/badge/WHO%20AFRO%20bulletins-110-1a1917?style=flat-square" />
  <img alt="Series" src="https://img.shields.io/badge/country%E2%80%93disease%20series-265-1a1917?style=flat-square" />
  <img alt="Arithmetic pass" src="https://img.shields.io/badge/arithmetic%20pass-95.9%25-1a1917?style=flat-square" />
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/github/license/nikolas-sapa/epipdf?style=flat-square&color=6b665e" /></a>
</p>

<p align="center">
  <a href="https://nikolas-sapa.github.io/epipdf/">Explore the live atlas</a> ·
  <a href="https://nikolas-sapa.github.io/epipdf/data/outbreaks.json">Dataset JSON</a> ·
  <a href="https://nikolas-sapa.github.io/epipdf/data/audit.json">Audit JSON</a> ·
  <a href="data/schema.md">Data contract</a>
</p>

WHO AFRO's weekly outbreak bulletins are the authoritative public record of outbreaks in the African Region, but that record is published as PDF tables. We found no public, verified, machine-readable, longitudinal, cross-disease dataset of those bulletins. EpiPDF reconstructs the record and publishes the extraction audit next to the data.

Built for the Blind Spot Hackathon 2026, theme: *After the headlines*.

![Africa outbreak atlas — DR Congo cholera, one bar per bulletin, with a time-lapse control above the map](docs/screenshots/atlas-overview.png)

## What you can do with it

| | |
| --- | --- |
| **Replay 2024–26** | Press *Play* above the map to watch every bulletin week accumulate. Country labels show the running case count, so outbreaks visibly spread instead of colours flickering. |
| **Read any country at a glance** | Each bar is the new cases one bulletin reported, with a plain-English summary: how many bulletins reported cases, the total, and the largest single update. |
| **Jump anywhere with ⌘K** | Type “kenya cholera” or “mpox” to open any of the 265 country–disease series, ranked by reported cases. |
| **Share the exact view** | The address bar tracks the country and disease (`?country=KEN&disease=cholera`); *Share* copies a link that reopens the same chart. |
| **Trace every number** | Every point names its source bulletin and page, links to the WHO record, and opens the extracted row. CSV export includes both the site's counts and the pipeline's raw deltas. |
| **See the audit, not a promise** | The verification ledger publishes arithmetic checks, parser disagreement, exclusions, manual checks and the live WHO cross-check, including the checks that failed. |

## See it

| | |
|---|---|
| ![Ghana cholera — 24 cases in Ada to the 7,098-case plateau, every milestone linked to its bulletin](docs/screenshots/ghana-cholera.png) | ![Verification ledger — 95.9% arithmetic pass, 56.75% parser agreement, 1 of 3 live WHO matches, all published](docs/screenshots/verification-ledger.png) |
| ![Ebola in week 41, 2026 — DR Congo's 8,978-case outbreak and Kenya's single imported case, as printed](docs/screenshots/ebola-evidence.png) | ![The bulletin row is the unit of evidence — printed row above, structured fields below](docs/screenshots/bulletin-provenance.png) |

## Snapshot

Current generated dataset: 13 December 2026. Numbers below are read from `data/outbreaks.json` and `data/audit.json`, not written from memory.

| Measure | Current value | Exact meaning |
| --- | ---: | --- |
| Extraction corpus | 111 bulletins · 12,082 rows · 27,138 numeric cells | Audit input. 110 bulletins contribute to the displayed series after filtering. |
| Published dataset | 47 countries · 265 country–disease series · 8,568 weekly observations | Public series in `outbreaks.json`. |
| Arithmetic pass rate | 11,590 of 12,082 rows · 95.9% | Rows with no arithmetic violation. This is not cell-level accuracy. |
| Rows excluded before publication | 268 | Rows with error-severity arithmetic violations. Warning rows remain disclosed in the audit. |
| Independent parser agreement | 56.75% | Share of comparable core field values that match among rows paired by two extraction implementations. This is not accuracy. |
| Manual reference checks | 5 of 5 passed | Narrow presence and range checks. They do not verify every published value. |
| Live WHO cross-check | 1 of 3 matched | Cholera country-year totals against WHO's global cholera dashboard. Central African Republic matched; Congo and Cameroon did not within 2%. |
| Reporting silences detected | 416 | Possible closures or temporary reporting gaps, subject to the coverage rules in the audit. |

A row-level arithmetic pass means the row did not trigger an arithmetic violation. It does not prove the extraction matches the PDF. The denominator includes 1,055 rows with no numeric cells; those rows pass because no numeric comparison is available.

### How the site counts new cases

Bulletins print a running total. Sometimes a misread row or a second event makes that total dip for a report or two before it returns. Counting every rise would count the same cases twice: South Sudan cholera would read 279,776 instead of 109,907. The atlas counts a new case only when the running total rises above its highest earlier value. A drop starts a new count only if the next reports stay low too, as when a new year or a new outbreak begins. The pipeline's raw deltas remain in `outbreaks.json` and in every CSV export.

## Proof: Ghana cholera, week by week

Ghana's cholera outbreak shows why the unit of work is a bulletin row, not a modelled curve. The first retained report in 2024-W35 lists 24 cases; the bulletin narrative places the epidemiological alert in Ada in August 2024. The printed cumulative total then moves from 475 in 2025-W04 to 5,293 in 2025-W05, reaches 7,098 cases and 51 deaths, and is later revised down to 7,086 after a reporting gap.

| Bulletin week | Printed cumulative cases | Printed cumulative deaths | What EpiPDF preserves |
| --- | ---: | ---: | --- |
| 2024-W35 | 24 | — | First retained report. Baseline, so no derived increase. |
| 2025-W04 | 475 | 3 | Next retained report in the series. |
| 2025-W05 | 5,293 | 42 | A 4,818-case change in the printed cumulative total. |
| 2025-W17 | 7,098 | 51 | Reported plateau. |
| 2025-W37 | 7,086 | 51 | Later revision after a reporting gap. |

The 475 → 5,293 jump is a difference between printed cumulative totals in consecutive bulletins, not proof that 4,818 people were infected in seven days. Earlier infections can enter a later cumulative total. EpiPDF keeps the jump, the bulletin identifiers, and the later revision visible instead of smoothing them away. [Inspect the Ghana series](https://nikolas-sapa.github.io/epipdf/#ghana) or check the hand-compared extraction evidence in [`data/ghana_reference.json`](data/ghana_reference.json).

```mermaid
flowchart LR
    pdf["WHO bulletin row<br/>country, event, cases, deaths"] --> cells["Extracted cells<br/>bulletin identifier + raw text"]
    cells --> arithmetic["Arithmetic check<br/>deaths and confirmed cases cannot exceed total cases"]
    cells --> series["Ghana cholera series<br/>43 retained weekly observations"]
    series --> longitudinal["Longitudinal check<br/>compare adjacent cumulative totals"]
    series --> reference["Manual reference<br/>outbreak-start window and peak range"]
    arithmetic --> audit["Published audit ledger"]
    longitudinal --> audit
    reference --> audit
```

## Quickstart

### Use the published data

```bash
curl -L https://nikolas-sapa.github.io/epipdf/data/outbreaks.json -o outbreaks.json
curl -L https://nikolas-sapa.github.io/epipdf/data/audit.json -o audit.json
```

The dashboard also downloads the selected country–disease series as CSV.

### Run the publication checks

Requires Python 3. No Python package installation is needed for verification or dataset assembly.

```bash
git clone https://github.com/nikolas-sapa/epipdf.git
cd epipdf
python3 -m unittest pipeline.test_build_data pipeline.test_verify
```

### Rebuild from the committed extraction

```bash
python3 pipeline/verify.py --offline \
  --strict-dir data/extracted \
  --loose-dir data/extracted_pos
python3 pipeline/build_data.py
python3 -m http.server 8000 --directory web
```

Open `http://localhost:8000`. Omit `--offline` in the verification step to attempt the live WHO cholera comparison. That check needs network access.

### Re-extract from the source PDFs

The PDF corpus is gitignored because of size. Reacquire it from WHO IRIS, then run both extractors. Extraction requires Poppler's `pdftotext` binary.

```bash
python3 pipeline/acquire.py
python3 pipeline/extract.py
python3 pipeline/extract_positional.py
python3 pipeline/verify.py --offline \
  --strict-dir data/extracted \
  --loose-dir data/extracted_pos
python3 pipeline/build_data.py
```

## Pipeline architecture

```mermaid
flowchart LR
    iris["WHO IRIS archive<br/>weekly outbreak bulletin PDFs"] --> acquisition["acquire.py<br/>enumerate and download"]
    acquisition --> pdfs["data/raw/bulletins<br/>local PDF corpus, gitignored"]
    pdfs --> strict["extract.py<br/>layout table parser"]
    pdfs --> positional["extract_positional.py<br/>independent positional parser"]
    strict --> rows["data/extracted<br/>row JSON, raw text, bulletin provenance"]
    positional -->|comparison input| verify{"verify.py"}
    rows -->|primary row corpus| verify

    verify --> arithmetic["Arithmetic<br/>parseability and internal consistency"]
    verify --> longitudinal["Longitudinal<br/>cumulative transitions and revisions"]
    verify --> dualparse["Dual-parse<br/>independent extractor agreement"]
    verify --> groundtruth["Ground truth<br/>manual references"]
    verify --> livewho["Live WHO cholera CSV<br/>when online"]
    verify --> silences["Silence detection<br/>missing expected reports"]

    arithmetic --> audit["data/audit.json<br/>published verification ledger"]
    longitudinal --> audit
    dualparse --> audit
    groundtruth --> audit
    livewho --> audit
    silences --> audit

    audit --> gate{"Publication gate<br/>exclude error-severity rows"}
    gate --> build["build_data.py"]
    build --> dataset["data/outbreaks.json<br/>country × disease × week"]
    build --> auditweb["web/data/audit.json<br/>public audit copy"]
    dataset --> webdata["web/data/outbreaks.json<br/>byte-identical dashboard copy"]
    webdata --> dashboard["Static public dashboard<br/>atlas, Ghana story, ledger, updates"]
    auditweb --> dashboard
```

## Verification architecture

The verification claim is layered. Each layer answers a different question, so the percentages cannot be collapsed into one accuracy score.

| Layer | Question it answers | Current result |
| --- | --- | --- |
| Arithmetic | Are numeric fields parseable and internally consistent? | 11,590 of 12,082 rows have no arithmetic violation, 95.9%. 492 rows have a warning or error. 268 error-severity rows are excluded before publication. |
| Longitudinal | Does a cumulative series move plausibly between reports? | 9,537 consistent transitions, 9 explicit or small revisions, 490 suspect transitions flagged for review. |
| Dual parse | Does an independent extraction implementation read the same values? | 56.75% of comparable core field values match across paired rows. Agreement can be wrong together, and disagreement does not identify which parser is wrong. |
| Manual ground truth | Does the extraction satisfy hand-verified reference checks? | 5 of 5 checks pass, including Ghana's outbreak-start window and peak range. These are presence and range checks, not row-by-row validation. |
| Live WHO cross-check | Do cholera aggregates match WHO's current public CSV? | In an online run on 13 December 2026, Central African Republic matched within 1 case: 724 observed versus 725 expected, with deaths exactly matched at 45. |
| Negative control | Can the checker fail when corruption is present? | [`pipeline.test_verify`](pipeline/test_verify.py) plants a row with `deaths=99` and `total_cases=10`. The verifier produces `deaths_exceed_total_cases` at error severity, and the clean control row passes. |
| Reporting silence | Did a country–disease series stop appearing when continued reporting was expected? | 416 possible closures or temporary gaps are flagged. Silence can mean outbreak closure, missing input files, or non-publication. |

The committed `data/audit.json` was generated offline and therefore records `skipped_offline` for the live WHO layer. The online result above came from rerunning the same verifier without `--offline`. The five manual checks remained 5/5. With the three live spot checks added, the combined count was 6/8 because Congo and Cameroon missed tolerance. The live comparison is therefore a spot check and review trigger, not a blanket validation. See [Limitations](#limitations).

[`pipeline.test_build_data`](pipeline/test_build_data.py) adds publication invariants: published observations must trace to retained extraction rows, error-severity rows must be absent, first reports must be baselines, and the dashboard copy must be byte-identical to the data copy.

## Data contract

- Public dataset: [`data/outbreaks.json`](data/outbreaks.json)
- Dashboard copy: [`web/data/outbreaks.json`](web/data/outbreaks.json)
- Full contract: [`data/schema.md`](data/schema.md)

One Ghana cholera observation shows the shape:

```json
{
  "week": "2025-W17",
  "cases_new": 12,
  "cases_cum": 7098,
  "deaths_new": 0,
  "deaths_cum": 51,
  "sources": [{ "bulletin": "oew-2025-w17", "page": null }]
}
```

Semantics that matter:

- `week` is the ISO week derived from the bulletin identifier.
- `cases_cum` and `deaths_cum` are cumulative values as printed in the bulletin.
- `cases_new` and `deaths_new` are derived non-negative changes since the previous available report. The first retained report is a baseline and uses `null`.
- Missing weeks are absent. They are not interpolated.
- A decrease in a cumulative total does not become negative new cases. It is handled as a revision or suspect transition in the audit.
- The dashboard may draw dashed carry-forward segments when no new report exists. Those segments are visual continuity, not additional observations.
- `sources` carries bulletin provenance. The `page` field exists in the schema, but no page values are populated in this snapshot.

## Prior art

The gap is real, but EpiPDF is not the first attempt to read these PDFs.

- [`globaldothealth/who-report-extractor`](https://github.com/globaldothealth/who-report-extractor) is the closest prior art: a 2022 prototype that extracts one CSV per WHO AFRO bulletin. Its last code push was in October 2022 and the repository publishes no extracted output files. That project validates the need. EpiPDF's contribution is the longitudinal dataset, verification ledger, public audit, and dashboard.
- [`CERI-KRISP/WHO-AFRO-weekly-reports-on-public-health-emergencies-txt`](https://github.com/CERI-KRISP/WHO-AFRO-weekly-reports-on-public-health-emergencies-txt) preserves bulletin text in a friendlier format. It does not publish a verified row-level country–disease time series.
- WHO's cholera dashboard is useful for cholera validation but does not cover the cross-disease weekly bulletin record.

## Limitations

1. **Coverage is incomplete.** The audit lists four input gaps totaling an estimated 34 missing bulletin files. Reporting-silence detection is restricted by which bulletin files are present.
2. **Extraction is not proven correct.** The 95.9% arithmetic pass rate is internal consistency at row level. The 56.75% dual-parse agreement shows substantial unresolved extraction ambiguity.
3. **The corpus mixes case definitions.** Some series count suspected cases, others confirmed cases, and some change over time. Series are not automatically comparable across diseases or countries.
4. **Series are not outbreak-episode identifiers.** The public key is country plus disease. Separate episodes of the same disease in one country can be collapsed into one series when disease names are normalized.
5. **The dashboard is selective.** Humanitarian-crisis rows are excluded from the displayed disease series. Rows with unrecognized diseases or no total case count are also absent.
6. **The geography is coarse.** The public dataset is country level. It does not reconstruct subnational spread.
7. **Provenance is incomplete.** Rows carry bulletin identifiers and raw extracted text in the extraction files, but page numbers are not populated in the current public dataset.
8. **Live validation is narrow.** The online WHO comparison is cholera-only and currently selects three country-year aggregates. Central African Republic matched within one case. Congo and Cameroon did not match within the 2% tolerance, which may reflect scope, corrections, overlapping events, missing bulletins, or extraction error.
9. **This is not operational surveillance.** The input bulletins can lag events, revise prior values, or stop reporting without explaining why. Use the audit and original PDFs before drawing conclusions.

## The row that closes the argument

Open the row-level extraction dataset for week 41 of 2026. [Row 1](https://github.com/nikolas-sapa/epipdf/blob/main/data/extracted/oew-2026-w41.json#L5-L17) is Kenya's one-case cross-border Bundibugyo virus disease (Ebola) row. [Row 26](https://github.com/nikolas-sapa/epipdf/blob/main/data/extracted/oew-2026-w41.json#L330-L342) is DR Congo: 8,978 confirmed cases and 4,336 deaths through 10 October 2026, with the outbreak still being reported in week 41. WHO AFRO had already described it as the largest Bundibugyo outbreak recorded and the [second-largest Ebola outbreak in history](https://afro.who.int/publications/ebola-bundibugyo-virus-disease-outbreak-democratic-republic-congo-uganda-weekly-10).

That outbreak can be absent from a person's newsfeed and still be present in the authoritative record. EpiPDF does not measure media attention. It makes the underlying record readable, traceable, and easier to inspect.

## Repository map

- `pipeline/`: acquisition, extraction, verification, dataset assembly, publication tests
- `data/`: schema, extracted rows, generated dataset, ground truth, audit
- `web/`: static dashboard and dashboard data copy
- `docs/`: evidence, submission material, demo notes, screenshot capture list

## Provenance, license, and status

- Primary source: WHO AFRO, *Weekly Bulletin on Outbreak and other Emergencies*, obtained through the [WHO IRIS archive](https://iris.who.int/) and the [WHO AFRO outbreak bulletin archive](https://www.afro.who.int/health-topics/disease-outbreaks/outbreaks-and-other-emergencies-updates).
- EpiPDF is an independent hackathon project. It is not produced or endorsed by WHO.
- Raw PDFs are not committed because `data/raw/` is gitignored. `pipeline/acquire.py` re-downloads them from WHO IRIS. Extracted row JSON, the generated dataset, and the audit are committed.
- No top-level license file has been added yet. Until the team chooses one, reuse rights for the code and derived dataset are unclear. WHO source documents remain subject to WHO terms. Font, flag, and icon assets have their own licenses under `web/`.
- Status: hackathon snapshot, not a maintained data service. Verify figures against the audit and original bulletins before reuse.
