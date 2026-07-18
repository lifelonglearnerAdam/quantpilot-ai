from __future__ import annotations

import unittest

try:
    from .run_retrospective import annual_window_dates, run_diagnostics
except ImportError:
    from run_retrospective import annual_window_dates, run_diagnostics


class RetrospectiveTests(unittest.TestCase):
    def test_three_year_window_requires_real_calendar_span(self) -> None:
        windows = annual_window_dates(["2020-01-02", "2021-01-04", "2022-01-04", "2023-01-04", "2024-01-04"])
        self.assertEqual(
            windows,
            [("2020-01-02", "2023-01-04"), ("2021-01-04", "2024-01-04")],
        )

    def test_report_is_diagnostic_and_gate_stays_closed(self) -> None:
        report, anti = run_diagnostics()
        self.assertEqual(report["evaluation"]["mode"], "diagnostic_price_only")
        self.assertFalse(report["evaluation"]["premium_gate_applied"])
        self.assertFalse(report["forward_observation_authorized"])
        self.assertFalse(report["real_money_allowed"])
        self.assertEqual(anti["gate"]["status"], "fail_insufficient_evidence")
        self.assertGreaterEqual(anti["null_tests"]["permutation_count"], 100)
        self.assertGreaterEqual(anti["null_tests"]["white_noise_count"], 100)


if __name__ == "__main__":
    unittest.main()
