# Data Contract v1 — both sides build against this. Changes only via PR + team agreement.

## data/outbreaks.json
```json
{
  "meta": {
    "generated": "2026-12-12T00:00:00Z",
    "bulletins_processed": 0,
    "audit": { "cells_total": 0, "agreement_pct": 0.0, "flagged": 0, "groundtruth_check": {"disease": "cholera", "match_pct": 0.0} }
  },
  "countries": [
    {
      "iso3": "GHA", "name": "Ghana",
      "diseases": [
        { "disease": "cholera",
          "weeks": [
            { "week": "2024-W42", "cases_new": 12, "cases_cum": 350, "deaths_new": 1, "deaths_cum": 20,
              "sources": [{"bulletin": "afro-2024-w42", "page": 3}] }
          ]}
      ]}
  ],
  "feed": [
    { "type": "new_event", "country": "GHA", "disease": "cholera", "week": "2024-W42", "text": "Ghana reports new cholera cases after 8 years of silence" }
  ]
}
```
- `week` = ISO week string. `cases_cum` = cumulative as printed in bulletin; `cases_new` = derived increase since the previous available report. The first retained report is a baseline, so `cases_new` and `deaths_new` are `null` there rather than restating the cumulative total as new.
- Series contain observed bulletin rows only. Missing weeks are absent rather than interpolated; a visualization may carry a cumulative total forward only when it is explicitly labeled as having no new report.
- Every cell with numbers carries `sources` with bulletin id + page.
- Feed types: `new_event` | `resurgence` | `silence` (stopped reporting) | `surge`.
- Diseases lowercase: cholera, mpox, measles, dengue, lassa fever, meningitis, marburg, polio, yellow fever.
