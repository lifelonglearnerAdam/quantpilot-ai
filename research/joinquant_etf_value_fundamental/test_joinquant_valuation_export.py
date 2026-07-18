from __future__ import annotations

import unittest

import pandas as pd

try:
    from .joinquant_monthly_valuation_export import batch_codes, normalize_valuation_frame
except ImportError:
    from joinquant_monthly_valuation_export import batch_codes, normalize_valuation_frame


class JoinQuantValuationExportTests(unittest.TestCase):
    def test_market_cap_unit_is_normalized_to_cny(self) -> None:
        frame = pd.DataFrame({
            "code": ["000001.XSHE"],
            "day": ["2020-06-30"],
            "market_cap": [123.5],
            "circulating_market_cap": [100.0],
            "pb_ratio": [1.2],
            "pe_ratio": [8.0],
            "capitalization": [10000.0],
        })
        row = normalize_valuation_frame("2020-06-30", frame)[0]
        self.assertEqual(row["market_cap_100m_cny"], 123.5)
        self.assertEqual(row["market_cap_cny"], 12_350_000_000.0)

    def test_future_valuation_is_rejected(self) -> None:
        frame = pd.DataFrame({
            "code": ["000001.XSHE"],
            "day": ["2020-07-01"],
            "market_cap": [123.5],
            "pb_ratio": [1.2],
        })
        with self.assertRaisesRegex(RuntimeError, "future valuation row"):
            normalize_valuation_frame("2020-06-30", frame)

    def test_batches_are_bounded(self) -> None:
        self.assertEqual([len(item) for item in batch_codes(map(str, range(401)))], [200, 200, 1])


if __name__ == "__main__":
    unittest.main()
