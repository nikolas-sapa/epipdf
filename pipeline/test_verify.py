import json
import tempfile
import unittest
from pathlib import Path

from pipeline import verify as verify_module


class VerificationTests(unittest.TestCase):
    def test_planted_deaths_above_total_cases_fails_and_clean_row_passes(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            extracted = root / "extracted"
            extracted.mkdir()
            rows = [
                {
                    "country_raw": "Ghana",
                    "event_raw": "Cholera",
                    "total_cases": 100,
                    "confirmed_cases": 50,
                    "deaths": 2,
                    "reporting_start": "1-Jan-26",
                    "reporting_end": "7-Jan-26",
                },
                {
                    "country_raw": "Ghana",
                    "event_raw": "Cholera",
                    "total_cases": 10,
                    "confirmed_cases": 5,
                    "deaths": 99,
                    "reporting_start": "1-Jan-26",
                    "reporting_end": "7-Jan-26",
                },
            ]
            (extracted / "oew-2026-w01.json").write_text(
                json.dumps({"bulletin": "oew-2026-w01", "rows": rows})
            )
            groundtruth = root / "groundtruth.json"
            groundtruth.write_text(json.dumps({"checks": []}))

            audit = verify_module.verify(
                extracted_dir=str(extracted),
                out_path=str(root / "audit.json"),
                groundtruth_path=str(groundtruth),
                offline=True,
            )

            arithmetic = audit["checks"]["arithmetic"]
            self.assertEqual(arithmetic["pass"], 1)
            self.assertEqual(arithmetic["fail"], 1)
            violations = arithmetic["violations"]
            self.assertTrue(any(
                v["row_ref"] == "oew-2026-w01#row-2"
                and v["type"] == "deaths_exceed_total_cases"
                and v["severity"] == "error"
                for v in violations
            ))
            self.assertFalse(any(v["row_ref"] == "oew-2026-w01#row-1" for v in violations))


if __name__ == "__main__":
    unittest.main()
