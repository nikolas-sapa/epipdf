# EpiPDF — Submission Draft (Blind Spot Hackathon 2026)
## Theme: "after the headlines"

---

## Q1: Why does this matter? (importance)

In 2023, cholera in Africa was front-page news. "Worst outbreak in decades" (AP, Jan 2023). Malawi's deadliest outbreak on record — 1,316 dead (Reuters, Feb 2023). Zambia declared emergencies; the global vaccine stockpile literally ran empty for seven weeks in early 2024.

Then the cameras left.

The dying didn't. In 2024 — the year coverage collapsed — cholera deaths in Africa ROSE to 4,182 across 20 countries, with 236,874 cases (Africa CDC). Case fatality worsened from 1.5% to 1.8%. Mpox was declared a global emergency in August 2024; after the emergency was lifted in September 2025, transmission continued — 21,306 cases across 30 African countries in the twelve months that followed, almost entirely invisible to international media.

Here is what nobody outside the response community knows: the data documenting all of this exists, and it is nearly useless. WHO AFRO publishes a weekly bulletin — typically ~80 ongoing events across the continent, outbreaks and humanitarian crises — exclusively as PDF documents. There is no API. No CSV. No structured dataset of any kind. If an epidemiologist, a journalist, an NGO logistics planner, or a machine-learning researcher wants to know how Ghana's cholera outbreak evolved week over week, their only option is to download dozens of PDFs and copy numbers by hand.

We know because we checked. The only prior attempts are two unmaintained scraping prototypes on GitHub and academic papers whose authors hand-assembled partial, single-disease series — one 2026 paper describes exactly this manual process because "public reporting has been sporadic." No maintained, verified, longitudinal, cross-disease dataset exists anywhere.

EpiPDF is that dataset — plus the verification machinery that makes it trustworthy, and a public dashboard that makes it visible.

## Q2: Who else is working on this? (neglectedness)

We searched for existing solutions across four categories:

1. **The publishers themselves.** WHO AFRO: PDFs only, no data export. Africa CDC: PDFs only. WHO's cholera dashboard covers cholera alone — no mpox, measles, dengue — and nothing at weekly event resolution.
2. **Outbreak intelligence platforms.** HealthMap and ProMED do real-time signal detection from news and informal reports. They detect that something is happening; they do not publish the verified, structured, longitudinal record of what happened. GOARN coordinates response operations, not data products.
3. **Open data repositories.** HDX carries a cholera-only WHO time series and regional files that stopped in 2016.
4. **Prior extraction attempts.** Two GitHub repos (globaldothealth's one-off CSV prototype; CERI-KRISP's raw text dumps) — both unmaintained, unverified, and neither is a dataset anyone can query. Their existence is itself evidence: researchers need this badly enough to keep attempting it, and it keeps dying because extraction without verification is not trustworthy enough to build on.

The gap is structural, not accidental: the bulletins exist to inform human readers during response operations. Nobody's job is the longitudinal record. After the headlines move on, there is no audience — and no infrastructure.

## Q3: Why is 24 hours enough? (scope)

We scoped ruthlessly: extraction pipeline + verification engine + public dashboard, proven on the diseases that matter most. The architecture is honest about its constraints:

- The pipeline is a batch process that produces versioned JSON — no servers, no real-time claims
- We verify rather than trust: dual-pass extraction agreement per cell, arithmetic checksums (deaths can never exceed cases), longitudinal consistency checks across bulletins, and cross-validation against WHO's published cholera totals
- We publish our audit: the dashboard shows exactly how many cells were extracted, what percentage passed verification, and which were flagged and excluded

What 24 hours was NOT enough for — and what we would build next:
- Africa CDC bulletin ingestion (image-scanned PDFs requiring vision extraction — a second independent source enabling cross-source verification)
- Subnational/province resolution (the data exists in narrative paragraphs)
- Alerting and API access for researchers
- Predictive signals (we deliberately made none — unvalidated forecasting in a health emergency is worse than no forecast)

## Phrase connection: "after the headlines"

Cholera in Africa is the purest case of a problem that hit the headlines and was never solved — because the headlines themselves were the only surveillance most of the world ever had. When coverage collapsed in 2024, deaths went UP. The information needed to see the crisis sat in weekly PDFs nobody could use at scale. We built the surveillance layer for what happens after the headlines fade: the permanent, verified, public record of outbreaks the world stopped watching.

Personal note: one of us lived in Ghana for three years. When cholera returned to Ada in 2024 — 7,000+ cases, 51 deaths, almost no international coverage — the outbreak's entire public data trail was rows in PDF tables. This dataset now includes that outbreak's complete arc, from the first 24 suspected cases in August 2024 through its peak.

## AI tools declaration
Built with Claude Code (pipeline, verification, dashboard scaffolding) and Devin. All extraction output is machine-verified; all statistics in this document are cited to primary sources.

## Sources
See docs/evidence.md — full citation list with URLs.
