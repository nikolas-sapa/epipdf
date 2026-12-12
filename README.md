# EpiPDF

**Africa's outbreak intelligence, liberated from PDFs — verified, structured, open.**

Every week, Africa CDC and WHO AFRO publish outbreak bulletins covering 55 countries — cholera, mpox, measles, and more. They are published only as PDFs, many of them image scans. There is no API, no structured dataset, no way to graph a single country's outbreak curve without hand-copying numbers from hundreds of documents.

EpiPDF is the missing data layer: an extraction + verification pipeline that turns those bulletins into a verified, provenance-tracked dataset, plus a public dashboard anyone can read.

Built in 24 hours for the Blind Spot Hackathon 2026. Theme connection: *after the headlines* — cholera in Africa was headline news in 2022–23; coverage faded, but 2024 was worse (236,874 cases, 4,182 deaths) and the data the world needs remains locked in PDFs.

## Structure
- `pipeline/` — acquisition, extraction, verification, dataset build (Python)
- `web/` — static public dashboard
- `data/` — generated dataset (JSON/CSV) + audit reports
- `docs/` — methodology, evidence, sources

## Status
Work in progress — see commit history. Full documentation lands with the v1 dataset.
