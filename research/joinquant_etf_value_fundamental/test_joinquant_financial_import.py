from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

try:
    from .import_joinquant_financial_exports import run, validate_rows
except ImportError:
    from import_joinquant_financial_exports import run, validate_rows


IDENTITY_FIELDS = ["code", "pub_date", "source_id", "end_date", "report_type"]


def valid_row(**updates: object) -> dict[str, object]:
    row: dict[str, object] = {
        "code": "000001.XSHE",
        "pub_date": "2020-04-20",
        "source_id": 1,
        "end_date": "2019-12-31",
        "report_type": 0,
        "net_profit": 100.0,
    }
    row.update(updates)
    return row


class JoinQuantFinancialImportTests(unittest.TestCase):
    def test_future_publication_is_rejected(self) -> None:
        errors = validate_rows(
            "STK_INCOME_STATEMENT",
            IDENTITY_FIELDS,
            [valid_row(pub_date="2026-07-18")],
        )
        self.assertTrue(any("after locked cutoff" in item["error"] for item in errors))

    def test_duplicate_revision_identity_is_rejected(self) -> None:
        row = valid_row()
        errors = validate_rows("STK_INCOME_STATEMENT", IDENTITY_FIELDS, [row, dict(row)])
        self.assertTrue(any("duplicate revision identity" in item["error"] for item in errors))

    def test_empty_import_fails_closed_without_touching_project_manifest(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            result = run(root, root / "manifest.json", root / "private.json")
        self.assertEqual(result["file_count"], 0)
        self.assertFalse(result["raw_version_import_passed"])
        self.assertFalse(result["historical_value_backtest_authorized"])

    def test_three_valid_tables_pass_raw_import_only(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for table in (
                "STK_INCOME_STATEMENT",
                "STK_CASHFLOW_STATEMENT",
                "STK_BALANCE_SHEET",
            ):
                payload = {
                    "table": table,
                    "fields": IDENTITY_FIELDS,
                    "requested_codes": ["000001.XSHE"],
                    "rows": [valid_row()],
                }
                (root / f"financial_{table.lower()}_0001.json").write_text(
                    json.dumps(payload),
                    encoding="utf-8",
                )
            result = run(root, root / "manifest.json", root / "private.json")
        self.assertTrue(result["raw_version_import_passed"])
        self.assertFalse(result["point_in_time_financial_gate_passed"])


if __name__ == "__main__":
    unittest.main()
