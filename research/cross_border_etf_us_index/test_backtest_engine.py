from __future__ import annotations

import unittest

try:
    from .backtest_engine import CostModel, metrics, run_strategy
except ImportError:
    from backtest_engine import CostModel, metrics, run_strategy


def rows(start: float) -> dict[str, dict[str, float]]:
    return {
        f"2024-01-{index:02d}": {"open": value, "close": value, "amount_cny": 1_000_000}
        for index, value in enumerate([1.0, 1.01, 1.02, 1.03, 1.04], start=1)
    }


class BacktestEngineTests(unittest.TestCase):
    def test_one_lot_and_minimum_commission_are_respected(self) -> None:
        asset = {"SP": rows(1), "ND": rows(1)}
        result = run_strategy("X1", asset, ("SP", "ND"), initial_capital=10_000)
        self.assertTrue(result["trades"])
        self.assertEqual(result["trades"][0]["shares"] % 100, 0)
        self.assertGreaterEqual(result["trades"][0]["commission"], 5)

    def test_metrics_include_cash_and_costs_in_ending_value(self) -> None:
        asset = {"SP": rows(1), "ND": rows(1)}
        result = run_strategy("X1", asset, ("SP", "ND"), initial_capital=10_000)
        report = metrics(result["equity"])
        self.assertEqual(report["days"], 5)
        self.assertIsNotNone(report["ending_value"])
        self.assertLess(report["ending_value"], 10_000 * 1.04)


if __name__ == "__main__":
    unittest.main()
