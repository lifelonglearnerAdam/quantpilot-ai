from __future__ import annotations

import unittest

try:
    from .joinquant_financial_revision_export import available_field_names, batch_codes
except ImportError:
    from joinquant_financial_revision_export import available_field_names, batch_codes


class FakeTable:
    code = object()
    pub_date = object()
    source_id = object()
    end_date = object()
    report_type = object()
    net_profit = object()


class JoinQuantFinancialExportTests(unittest.TestCase):
    def test_batches_never_exceed_locked_size(self) -> None:
        batches = batch_codes([f"{number:06d}.XSHE" for number in range(23)], size=10)
        self.assertEqual([len(batch) for batch in batches], [10, 10, 3])

    def test_invalid_batch_size_is_rejected(self) -> None:
        with self.assertRaises(ValueError):
            batch_codes(["000001.XSHE"], size=0)

    def test_field_selection_keeps_revision_identity(self) -> None:
        names = available_field_names(
            FakeTable,
            ("code", "pub_date", "source_id", "end_date", "report_type", "net_profit", "missing"),
        )
        self.assertEqual(
            names,
            ["code", "pub_date", "source_id", "end_date", "report_type", "net_profit"],
        )


if __name__ == "__main__":
    unittest.main()
