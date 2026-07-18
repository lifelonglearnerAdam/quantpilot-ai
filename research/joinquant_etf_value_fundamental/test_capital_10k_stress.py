from __future__ import annotations

import unittest

try:
    from .capital_10k_stress import CONSTRAINTS, build_blocked_report
except ImportError:
    from capital_10k_stress import CONSTRAINTS, build_blocked_report


class Capital10kStressTests(unittest.TestCase):
    def test_failed_data_gate_has_no_fake_performance_or_orders(self) -> None:
        report = build_blocked_report(
            {
                "historical_value_backtest_authorized": False,
                "blocking_findings": ["missing history"],
            },
            {"performance_results_generated": False},
        )
        self.assertFalse(report["performance_metrics_generated"])
        self.assertIsNone(report["continuous_account"]["metrics"])
        self.assertIsNone(report["continuous_account"]["orders"])
        self.assertIsNone(report["reset_to_10k_each_window"]["metrics"])
        self.assertFalse(report["forward_observation_authorized"])
        self.assertFalse(report["real_money_allowed"])

    def test_constraints_match_locked_protocol(self) -> None:
        self.assertEqual(CONSTRAINTS["initial_capital_cny"], 10_000)
        self.assertEqual(CONSTRAINTS["lot_size_shares"], 100)
        self.assertEqual(CONSTRAINTS["minimum_commission_cny"], 5)
        self.assertEqual(CONSTRAINTS["maximum_positions"], 2)
        self.assertFalse(CONSTRAINTS["fractional_shares_allowed"])

    def test_passed_gate_cannot_reuse_blocked_report(self) -> None:
        with self.assertRaises(RuntimeError):
            build_blocked_report(
                {"historical_value_backtest_authorized": True},
                {"performance_results_generated": True},
            )


if __name__ == "__main__":
    unittest.main()

