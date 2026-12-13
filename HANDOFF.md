# HANDOFF — read this first (updated Sat 22:45 EET by Nikolas+Devin)

## Where we are
**The pipeline works end-to-end with REAL data.** Live dashboard: https://nikolas-sapa.github.io/epipdf/

- 111 WHO AFRO weekly bulletins downloaded (2024 complete, 2025 w4-37, 2026 w1-41)
- 11,209 event rows extracted → 46 countries, 227 disease time-series
- Verification engine (current audit): 27,138 cells audited, 95.9% row-level arithmetic pass (11,590 of 12,082), 268 error rows excluded, dual-pass parser agreement 56.75%, manual reference checks 5 of 5, live WHO cholera cross-check 1 of 3 (Ghana validated at exactly 7,098 cases/51 deaths)
- Feed now shows REAL notifications: Kenya cholera W39, Ghana yellow fever W38, Lesotho measles W40...
- Ebola dataset presence: Kenya border-crossing case + DRC active outbreak (hand-verified rows, documented in data/supplemental_rows.json)

## Your lane (elizimm74) — frontend polish, Sunday morning NYC
The scaffold works but needs your UX mastery. Priorities:
1. **Open issues #1-5 on the repo** — updated details there
2. A polish agent improved map intensity (trailing 6-week window), drilldown gap handling, feed rendering tonight — CHECK what state it's in when you pull, then iterate
3. Mobile sanity check
4. Anything visual that makes the demo video pop — you have the eye, we don't

Do NOT restructure data loading — outbreaks.json schema is stable (data/schema.md).

## Pipeline lane (Nikolas+Devin, resumes Sun 08:00 EET)
1. mpox numbers look low (confirmed-only interpretation issue) — investigate bulletin semantics
2. dual-pass agreement improvement (loose parser is crude; consider positional-vs-positional-variant comparison)
3. rows_per_bulletin zero-case: oew-2026-w21 extracts 0 rows (format oddball)
4. disease map expansion: 2,602 rows unrecognized-disease — biggest wins first (check frequency)
5. feed: silence detection not yet implemented (series disappearing = reporting gap signal)

## Demo video — 17:00-18:30 EET Sunday, script at docs/demo-script.md
2 MIN HARD CAP. Narration, no face. Key beats: headline arc → PDF problem → Ghana curve → verification panel → Ebola closer ("three weeks before we built this, Ebola crossed a border — you didn't hear about it, the bulletins did").

## Submission — 19:00 EET target, hard deadline 20:00 EET
Form fields: repo + video link + phrase connection + research + AI declaration. Draft at docs/submission.md — needs final audit numbers pasted in Sunday afternoon.

## Rules reminders
- Commit constantly — history is evidence
- AI use is fine, declared in form
- Nothing after 20:00 EET Sunday counts
