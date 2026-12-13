# EpiPDF — Blind Spot Hackathon submission draft

**Theme:** After the headlines

**Live dashboard:** https://nikolas-sapa.github.io/epipdf/

**Repository and audit:** https://github.com/nikolas-sapa/epipdf

Figures below reflect the dataset generated **December 13, 2026, at 04:24 UTC**. Check them again if the pipeline is rerun before submission.

## Why does this matter?

An outbreak does not end when attention moves elsewhere. In 2024, Africa CDC reported 236,874 cholera cases and 4,182 deaths across 20 African Union member states. Those figures are distinct from the WHO African Region's totals because the reporting scopes differ. [Africa CDC](https://khub.africacdc.org/records/resource/epidemic-intelligence-weekly-report-3) · [WHO AFRO](https://www.afro.who.int/publications/monthly-regional-cholera-bulletin-december-2024)

The historical record is difficult to use. WHO AFRO's weekly outbreak bulletins contain country and disease figures in PDF tables. A journalist, researcher, or responder trying to follow one outbreak across weeks must find and reconcile figures across reports. [WHO bulletin archive](https://www.afro.who.int/health-topics/disease-outbreaks/outbreaks-and-other-emergencies-updates)

EpiPDF turns that record into an open, explorable dataset. In the current dashboard snapshot, **110 bulletins contribute 8,556 weekly observations to 265 country-and-disease series across 47 countries**. A reader can choose a country and disease, follow reported cases or deaths over time, and inspect the bulletin identifier associated with a report.

Ghana makes the value tangible. The extracted cholera series starts with 24 suspected cases in 2024 week 35 and reaches a reported peak of 7,098 cases and 51 deaths. The dashboard makes that trajectory visible while showing gaps and later changes in reported totals. [Explore Ghana](https://nikolas-sapa.github.io/epipdf/#ghana) · [Ghana reference data](../data/ghana_reference.json)

## Who else is working on this, and what gap remains?

There is valuable prior work. WHO publishes the bulletins and cholera-specific reporting. [globaldothealth's extractor](https://github.com/globaldothealth/who-report-extractor) previously converted bulletin information to CSV, and [CERI-KRISP's repository](https://github.com/CERI-KRISP/WHO-AFRO-weekly-reports-on-public-health-emergencies-txt) provides bulletin text conversions. These projects demonstrate both the usefulness and difficulty of extracting this record.

Our contribution combines a country-and-disease time-series interface with a published extraction audit and source identifiers in one workflow. We have not established that EpiPDF is the only dataset or that others have no comparable features. The current corpus is a reconstruction from a subset of WHO AFRO bulletins, with missing input intervals and country-level granularity.

## Why was this achievable in 24 hours?

We scoped the build to a repeatable batch pipeline and a static dashboard. The pipeline acquires bulletins, extracts event tables, runs checks, and produces JSON for the public interface. The demo starts with the interactive atlas, drills into a specific country and disease, and shows the audit alongside the result.

The current audit makes the tradeoffs visible:

- **27,138 numeric cells** were included in the audit snapshot.
- **11,590 of 12,082 checked rows passed arithmetic checks**, a **95.9% row-level pass rate**. This is not the percentage of cells proven correct.
- The two extraction methods achieved **56.75% agreement** across comparable fields. The disagreement is a reason for further review, not a measure of overall accuracy.
- **Five of five manual ground-truth checks passed.** These are limited checks, including range and existence tests, rather than independent verification of every published value. [Ground-truth checks](../data/groundtruth.json)
- **268 error-severity rows were excluded** from the public dataset. Warning- and information-level flags remain disclosed in the audit. [Published audit](https://nikolas-sapa.github.io/epipdf/data/audit.json)
- The live WHO cholera cross-check was **skipped offline** in this snapshot. It must not be presented as a completed validation.

The current snapshot also has missing source intervals, does not ingest the scanned Africa CDC bulletin archive, and excludes humanitarian-crisis rows. Mpox series often reflect confirmed cases, so they are not directly comparable with series that include suspected cases. Next steps are better extraction agreement, closing input gaps, adding Africa CDC as an independent source, and expanding subnational detail.

## Connection to “after the headlines”

News coverage can make an outbreak visible for a moment. The underlying reports continue to matter after that moment, when researchers and communities still need a way to follow the record. EpiPDF makes that record easier to find and inspect, with the audit alongside it.

Our evidence includes examples of prominent 2022–2024 outbreak coverage, but we have not established a quantitative, continent-wide decline in coverage. We therefore frame the theme as a question of sustained access to the record, rather than claiming to have measured media attention. [Evidence and sources](evidence.md)

## AI tools declaration

The existing team draft names **Claude Code and Devin** for pipeline, verification, and dashboard scaffolding. **OpenAI Codex** was also used for frontend implementation, review, and submission and demo-script editing. The team should verify the complete tool list and describe each member's use accurately in the submission form. Automated checks and AI assistance do not replace human verification of the data or claims.
