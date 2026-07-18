from __future__ import annotations

import unittest

try:
    from .completion_audit import REQUIRED_ARTIFACTS, audit
except ImportError:
    from completion_audit import REQUIRED_ARTIFACTS, audit


class CompletionAuditTests(unittest.TestCase):
    def test_required_deliverables_include_independent_negative_reports(self) -> None:
        self.assertIn("CAPITAL_10K_STRESS_REPORT.json", REQUIRED_ARTIFACTS)
        self.assertIn("FORWARD_OBSERVATION_STATUS.json", REQUIRED_ARTIFACTS)
        self.assertIn("FINANCIAL_DEEP_READ_AUDIT.json", REQUIRED_ARTIFACTS)
        self.assertIn("DATA_QUALITY_REPORT.json", REQUIRED_ARTIFACTS)

    def test_current_negative_research_completion_is_proven(self) -> None:
        report = audit()
        self.assertTrue(report["passed"], report["missing_artifacts"])
        self.assertEqual(report["status"], "negative_research_complete")
        self.assertIsNone(report["candidate_selected"])
        self.assertFalse(report["performance_results_generated"])
        self.assertFalse(report["forward_observation_authorized"])
        self.assertFalse(report["strategy_stability_claimed"])
        self.assertFalse(report["real_money_allowed"])
        self.assertTrue(all(item["satisfied"] for item in report["requirements"]))


if __name__ == "__main__":
    unittest.main()

