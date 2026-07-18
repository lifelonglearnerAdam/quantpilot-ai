from __future__ import annotations

import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

try:
    from .import_joinquant_valuation_exports import run, validate_snapshot
except ImportError:
    from import_joinquant_valuation_exports import run, validate_snapshot


def snapshot(**row_updates: object) -> dict[str, object]:
    row = {
        "query_date": "2020-06-30",
        "returned_date": "2020-06-30",
        "code": "000001.XSHE",
        "market_cap_100m_cny": 100.0,
        "market_cap_cny": 10_000_000_000.0,
        "pb_ratio": 1.2,
        "pe_ratio": 8.0,
        "capitalization_10k_shares": 1000.0,
    }
    row.update(row_updates)
    return {
        "query_date": "2020-06-30",
        "universe_count": 1,
        "row_count": 1,
        "code_coverage": 1.0,
        "missing_codes": [],
        "rows": [row],
    }


class JoinQuantValuationImportTests(unittest.TestCase):
    def test_future_valuation_is_rejected(self) -> None:
        errors = validate_snapshot(snapshot(returned_date="2020-07-01"))
        self.assertTrue(any("future valuation" in item for item in errors))

    def test_market_cap_unit_mismatch_is_rejected(self) -> None:
        errors = validate_snapshot(snapshot(market_cap_cny=100.0))
        self.assertTrue(any("unit conversion mismatch" in item for item in errors))

    def test_code_count_cannot_exceed_declared_universe(self) -> None:
        payload = snapshot()
        payload["universe_count"] = 0
        payload["rows"] = payload["rows"] * 2
        payload["rows"][1] = dict(payload["rows"][1], code="000002.XSHE")
        payload["row_count"] = 2
        payload["universe_count"] = 1
        errors = validate_snapshot(payload)
        self.assertTrue(any("exceeds declared" in item for item in errors))

    def test_empty_import_fails_closed(self) -> None:
        with TemporaryDirectory() as directory:
            root = Path(directory)
            result = run(root / "input", root / "manifest.json", root / "private.json")
        self.assertFalse(result["valuation_import_passed"])
        self.assertFalse(result["historical_value_backtest_authorized"])
        self.assertEqual(result["coverage"], 0)

    def test_valid_file_is_imported_but_does_not_authorize_backtest(self) -> None:
        with TemporaryDirectory() as directory:
            root = Path(directory)
            input_dir = root / "input"
            input_dir.mkdir()
            payload = {"snapshots": [snapshot()]}
            (input_dir / "monthly_valuation_2020.json").write_text(
                json.dumps(payload), encoding="utf-8"
            )
            result = run(input_dir, root / "manifest.json", root / "private.json")
        self.assertEqual(result["valid_snapshot_count"], 1)
        self.assertFalse(result["valuation_import_passed"])
        self.assertFalse(result["historical_value_backtest_authorized"])


if __name__ == "__main__":
    unittest.main()
