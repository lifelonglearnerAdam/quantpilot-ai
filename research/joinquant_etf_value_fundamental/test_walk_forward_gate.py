from __future__ import annotations

import unittest

try:
    from .run_walk_forward import build_report
except ImportError:
    from run_walk_forward import build_report


class WalkForwardDataGateTests(unittest.TestCase):
    def test_failed_data_gate_never_generates_performance(self) -> None:
        report = build_report({
            "historical_value_backtest_authorized": False,
            "fundamental_data": {
                "weight_coverage": 0.0,
                "required_weight_coverage": 0.8,
                "point_in_time_financial_observations": 0,
            },
            "blocking_findings": ["missing history"],
        })
        self.assertFalse(report["performance_results_generated"])
        self.assertFalse(report["forward_observation_authorized"])
        self.assertEqual(report["rolling_windows"], [])
        self.assertTrue(all(item["performance_metrics"] is None for item in report["structures"].values()))

    def test_passed_gate_refuses_to_reuse_blocked_report(self) -> None:
        with self.assertRaises(RuntimeError):
            build_report({"historical_value_backtest_authorized": True})


if __name__ == "__main__":
    unittest.main()
