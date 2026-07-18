from __future__ import annotations

import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

try:
    from .anti_overfit import (
        build_blocked_report,
        evaluate_evidence,
        load_and_evaluate,
        reconcile_contributions,
    )
except ImportError:
    from anti_overfit import (
        build_blocked_report,
        evaluate_evidence,
        load_and_evaluate,
        reconcile_contributions,
    )


def valid_evidence() -> dict[str, object]:
    windows = []
    for year in (2015, 2016, 2017):
        windows.append({
            "train_start": f"{year}-01-01",
            "train_end": f"{year + 1}-01-01",
            "validation_start": f"{year + 1}-01-01",
            "validation_end": f"{year + 2}-01-01",
            "test_start": f"{year + 2}-01-01",
            "test_end": f"{year + 5}-01-01",
            "feature_cutoff_max": f"{year + 1}-12-31",
            "test_net_return": 0.05,
        })
    return {
        "strategy_id": "F3",
        "data_manifest_sha256": "a" * 64,
        "data_gate_passed": True,
        "strategy_frozen": True,
        "future_period_is_after_lock": True,
        "research_locked_at": "2026-07-17",
        "future_observation_start": "2026-07-20",
        "windows": windows,
        "parameter_neighbours": [
            {"name": f"n{index}", "net_return": 0.02 if index < 4 else -0.01}
            for index in range(6)
        ],
        "base_net_return": 0.08,
        "cost_stress": {"1": 0.08, "2": 0.06, "3": 0.03},
        "one_day_extra_delay_net_return": 0.07,
        "best_year_share": 0.40,
        "without_best_year_net_return": 0.02,
        "best_asset_share": 0.50,
        "without_best_asset_net_return": 0.01,
        "contribution_ledger": {
            "total_positive_profit": 100.0,
            "years": {"2018": 40.0, "2019": 35.0, "2020": 25.0},
            "assets": {"510300": 50.0, "510500": 30.0, "510880": 20.0},
        },
        "second_source": {
            "max_absolute_difference_bps": 20,
            "same_conclusion": True,
            "source_manifest_sha256": "b" * 64,
        },
        "permutation_placebo": {
            "real_statistic": 2.0,
            "permutation_count": 100,
            "null_statistics": [0.0] * 100,
            "random_seed": 20260717,
        },
        "white_noise": {
            "real_statistic": 2.0,
            "noise_count": 100,
            "noise_statistics": [0.5] * 100,
            "random_seed": 20260718,
        },
        "trial_count": 1,
        "trial_registry_complete": True,
        "trial_registry_sha256": "c" * 64,
    }


class AntiOverfitTests(unittest.TestCase):
    def test_failed_data_gate_never_generates_performance(self) -> None:
        result = build_blocked_report({
            "historical_value_backtest_authorized": False,
            "fundamental_data": {
                "weight_coverage": 0,
                "point_in_time_financial_observations": 0,
            },
            "blocking_findings": ["missing point-in-time evidence"],
        })
        self.assertFalse(result["passed"])
        self.assertFalse(result["historical_results_generated"])
        self.assertIsNone(result["performance_metrics"])
        self.assertTrue(all(item["metrics"] is None for item in result["checks"].values()))

    def test_complete_evidence_can_pass_without_authorizing_real_money(self) -> None:
        result = evaluate_evidence(valid_evidence())
        self.assertTrue(result["passed"])
        self.assertTrue(result["forward_observation_authorized"])
        self.assertFalse(result["real_money_allowed"])
        self.assertEqual(len(result["checks"]), 11)

    def test_temporal_leak_fails_closed(self) -> None:
        evidence = valid_evidence()
        evidence["windows"][0]["feature_cutoff_max"] = evidence["windows"][0]["test_start"]
        result = evaluate_evidence(evidence)
        self.assertFalse(result["passed"])
        self.assertFalse(result["checks"]["time_isolation"]["passed"])
        self.assertFalse(result["forward_observation_authorized"])

    def test_multiple_trial_penalty_is_applied_to_placebo(self) -> None:
        evidence = valid_evidence()
        evidence["trial_count"] = 10
        result = evaluate_evidence(evidence)
        placebo = result["checks"]["permutation_placebo"]
        self.assertFalse(placebo["passed"])
        self.assertGreater(placebo["metrics"]["bonferroni_adjusted_p_value"], 0.05)

    def test_missing_frozen_flags_do_not_execute_checks(self) -> None:
        evidence = valid_evidence()
        evidence["strategy_frozen"] = False
        result = evaluate_evidence(evidence)
        self.assertEqual(result["status"], "blocked_evidence_incomplete")
        self.assertFalse(result["historical_results_generated"])
        self.assertFalse(result["forward_observation_authorized"])
        self.assertFalse(result["real_money_allowed"])
        self.assertTrue(all(item["status"] == "not_executed" for item in result["checks"].values()))

    def test_parameter_neighbourhood_requires_exact_pre_registered_count(self) -> None:
        evidence = valid_evidence()
        evidence["parameter_neighbours"] = evidence["parameter_neighbours"][:5]
        result = evaluate_evidence(evidence)
        self.assertFalse(result["checks"]["parameter_neighbourhood"]["passed"])

    def test_higher_cost_cannot_improve_net_return(self) -> None:
        evidence = valid_evidence()
        evidence["cost_stress"] = {"1": 0.03, "2": 0.04, "3": 0.05}
        result = evaluate_evidence(evidence)
        self.assertFalse(result["checks"]["cost_stress"]["passed"])
        self.assertFalse(result["checks"]["cost_stress"]["metrics"]["non_increasing_with_cost"])

    def test_contribution_ledger_must_reconcile_by_year_and_asset(self) -> None:
        evidence = valid_evidence()
        evidence["contribution_ledger"]["assets"]["510300"] = 49.0
        reconciliation = reconcile_contributions(evidence)
        self.assertFalse(reconciliation["passed"])
        result = evaluate_evidence(evidence)
        self.assertFalse(result["checks"]["best_year_exclusion"]["passed"])
        self.assertFalse(result["checks"]["best_asset_exclusion"]["passed"])

    def test_unreadable_evidence_has_complete_fail_closed_flags(self) -> None:
        with TemporaryDirectory() as directory:
            result = load_and_evaluate(Path(directory) / "missing.json")
        self.assertEqual(result["status"], "blocked_evidence_unreadable")
        self.assertFalse(result["historical_results_generated"])
        self.assertFalse(result["forward_observation_authorized"])
        self.assertFalse(result["real_money_allowed"])


if __name__ == "__main__":
    unittest.main()
