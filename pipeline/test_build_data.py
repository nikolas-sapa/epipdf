"""Publication invariants. Run python3 -m unittest pipeline.test_build_data from the repo root."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from pipeline import build_data as build


class PublicationTests(unittest.TestCase):
    def test_filter_uses_bulletin_local_index_before_deduplication(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            extracted = root / "data" / "extracted"
            extracted.mkdir(parents=True)
            audit = root / "data" / "audit.json"
            output = root / "data" / "outbreaks.json"
            web = root / "web" / "data" / "outbreaks.json"
            for week, totals in [(1, [10]), (2, [12, 102]), (3, [103]), (4, [17])]:
                bid = f"oew-2025-w{week:02}"
                rows = [dict(country_raw="Ghana", event_raw="Cholera", total_cases=n, deaths=1)
                        for n in totals]
                (extracted / (bid + ".json")).write_text(json.dumps(dict(bulletin=bid, rows=rows)))
            violations = [
                dict(bulletin="oew-2025-w01", row_index=0, severity="warning"),
                dict(bulletin="oew-2025-w02", row_index=1, severity="error"),
                dict(bulletin="oew-2025-w03", row_index=0, severity="error"),
            ]
            audit.write_text(json.dumps({"checks": {"arithmetic": {"violations": violations}}}))
            with patch.multiple(build, BASE=tmp, EXTRACTED=str(extracted), AUDIT=str(audit),
                                OUT_DATA=str(output), OUT_WEB=str(web)):
                build.main()
                with self.assertRaises(ValueError):
                    build.load_rows({("oew-2025-w03", 9)})
            self.assertEqual(output.read_bytes(), web.read_bytes())
            data = json.loads(web.read_text())
            self.assertEqual(data["meta"]["ledger"]["rows_excluded"], 2)
            weeks = data["countries"][0]["diseases"][0]["weeks"]
            self.assertEqual([w["week"] for w in weeks], ["2025-W01", "2025-W02", "2025-W04"])
            self.assertEqual([w["cases_cum"] for w in weeks], [10, 12, 17])
            self.assertIsNone(weeks[0]["cases_new"])
            self.assertEqual(weeks[-1]["cases_new"], 5)

    def test_published_series_match_retained_rows(self):
        root = Path(build.BASE)
        published = Path(build.OUT_WEB).read_bytes()
        self.assertEqual(Path(build.OUT_DATA).read_bytes(), published)
        data = json.loads(published)
        audit = json.loads((root / "web/data/audit.json").read_text())
        errors = {(v["bulletin"], v["row_index"]) for v in audit["checks"]["arithmetic"]["violations"]
                  if v["severity"] == "error"}
        self.assertEqual(data["meta"]["ledger"]["rows_excluded"], len(errors))
        rows = set()
        for path in Path(build.EXTRACTED).glob("*.json"):
            bulletin = json.loads(path.read_text())
            bid = bulletin["bulletin"]
            for i, row in enumerate(bulletin["rows"]):
                if (bid, i) not in errors:
                    rows.add((bid, build.norm_country(row["country_raw"]), build.norm_disease(row["event_raw"]),
                              row.get("total_cases"), row.get("deaths")))
        for country in data["countries"]:
            for disease in country["diseases"]:
                previous = {}
                for w in disease["weeks"]:
                    bid = w["sources"][0]["bulletin"]
                    self.assertIn((bid, country["iso3"], disease["disease"], w["cases_cum"], w["deaths_cum"]), rows)
                    self.assertEqual(w["week"], "%04d-W%02d" % build.week_key(bid))
                    self.assertLessEqual(w["deaths_cum"] or 0, w["cases_cum"])
                    for key in ("cases", "deaths"):
                        total = w[key + "_cum"]
                        if total is not None:
                            if key in previous:
                                self.assertEqual(w[key + "_new"], max(0, total - previous[key]))
                            else:
                                self.assertIsNone(w[key + "_new"])
                            previous[key] = total
