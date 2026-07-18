from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

import pandas as pd

try:
    from .import_joinquant_index_exports import run, validate_snapshot
    from .joinquant_historical_index_export import iter_months, normalize_snapshot
except ImportError:
    from import_joinquant_index_exports import run, validate_snapshot
    from joinquant_historical_index_export import iter_months, normalize_snapshot


class JoinQuantHistoricalIndexExportTests(unittest.TestCase):
    def test_locked_month_range(self) -> None:
        months = iter_months()
        self.assertEqual(months[0], (2015, 1))
        self.assertEqual(months[-1], (2026, 6))
        self.assertEqual(len(months), 138)

    def test_export_rejects_future_fallback(self) -> None:
        weights = pd.DataFrame({
            "date": ["2020-07-01"],
            "weight": [100.0],
        }, index=["000001.XSHE"])
        with self.assertRaisesRegex(RuntimeError, "future nearest-date fallback"):
            normalize_snapshot("000300.XSHG", "2020-06-30", weights, ["000001.XSHE"])

    def test_import_rejects_bad_weight_sum(self) -> None:
        snapshot = {
            "index_id": "000300.XSHG",
            "query_date": "2020-06-30",
            "rows": [{
                "code": "000001.XSHE",
                "returned_date": "2020-06-29",
                "weight": 80.0,
            }],
        }
        self.assertIn("weight sum out of range", validate_snapshot(snapshot)[0])

    def test_empty_import_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            temp_root = Path(directory)
            result = run(
                temp_root,
                output_manifest=temp_root / "manifest.json",
                private_output=temp_root / "private.json",
            )
        self.assertEqual(result["coverage"], 0.0)
        self.assertFalse(result["historical_index_weight_gate_passed"])
        self.assertFalse(result["historical_value_backtest_authorized"])


if __name__ == "__main__":
    unittest.main()
