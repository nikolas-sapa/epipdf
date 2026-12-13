# Verification methodology

EpiPDF treats every extracted number as suspect until corroborated. This document describes the five verification layers, what each can and cannot prove, and the negative-control evidence that the system actually works.

## Why extraction without verification is noise

PDF table extraction fails silently. A shifted column, a wrapped country name, a footnote digit absorbed into a total — each produces plausible numbers that are wrong. Any pipeline that publishes extraction output without audit is publishing unmeasurable noise. The audit is not a feature of EpiPDF; it is the product, and the dataset is its output.

## Layer 1 — Arithmetic validation

Every row is checked for internal consistency: deaths cannot exceed total cases, confirmed cannot exceed total, values must parse as non-negative integers within plausible magnitude.

- Current snapshot: **11,590 rows pass, 492 fail**
- Rows failing at error severity are **excluded before series construction** (268 rows) and accounted publicly in `data/audit.json`
- What this proves: internal consistency. What it cannot prove: that a self-consistent row was read from the right table cells.

## Layer 2 — Independent dual-parse comparison

Two extraction engines with independent logic — a layout-table parser and a positional parser — process the same bulletins. Their outputs are compared cell by cell: **27,138 numeric cells** in the current audit.

- Agreement is reported as a percentage of comparable values (currently **56.75%**)
- This is an *agreement* metric, not an accuracy metric. Two parsers can share blind spots — most divergence comes from genuinely ambiguous table geometry (merged cells, wrapped rows), not random noise
- Disagreements are surfaced for review, never averaged or silently resolved

## Layer 3 — Longitudinal consistency

Cumulative series must behave like cumulative series. Adjacent observations are compared: decreases are flagged as revisions, implausible jumps as suspects.

- Current snapshot: **9,537 consistent transitions, 9 revisions, 490 suspects**
- Revisions are often legitimate — national authorities correct totals downward (Ghana cholera 7,098 → 7,086). We publish them as revisions rather than overriding them: the bulletin record is the record.

## Layer 4 — Hand-verified ground truth

Manual anchors: values read by a human directly from the source PDFs and corroborated against independent sources. Current: **5/5 manual checks pass**. The format and provenance requirements for new anchors are in CONTRIBUTING.md — an anchor without a bulletin reference and independent corroboration is not accepted.

## Layer 5 — Live WHO cross-check

Where WHO publishes machine-readable surveillance of the same events (the cholera dashboard), extracted values are compared live at audit time.

- Current: 3 countries compared; Central African Republic matches within 1 case (724 vs 725, deaths exact); Congo and Cameroon diverge beyond tolerance and are **disclosed in the audit rather than corrected silently**
- Divergence does not mean we are wrong — it means the bulletins and the dashboard disagree, which is itself epidemiologically interesting. We report what the bulletins say, because provenance to the bulletin record is the product's contract.

## Negative controls — testing the tester

A verification system that has never been observed catching an error is itself unverified. The test suite includes synthetic bulletins with deliberately planted corruption: shifted columns, impossible values, wrapped rows. The verifier catches them (see `pipeline/test_verify.py`). This is the evidence that the pass rates above mean something.

## Reporting silences

When a series that reports regularly stops appearing in bulletins, the absence is itself a signal: either the event ended, or surveillance stopped. **416 silences** are detected in the current audit and published with the affected weeks. EpiPDF never interpolates across them — missing weeks are missing data, and the honest gap is more valuable than a smooth invented curve.

## What we cannot verify

Honesty about the boundary matters as much as the verification itself:

- **Extraction fidelity on unverifiable rows**: most rows have no independent machine-readable source. Agreement + arithmetic + anchors bound the error rate but cannot eliminate it
- **Bulletin accuracy**: if the bulletin itself is wrong, we faithfully reproduce a wrong number. EpiPDF verifies the extraction, not the epidemiology
- **Completeness**: 34 ISO weeks are absent from the corpus; absence in our dataset can mean absence in our acquisition, not absence of outbreak
