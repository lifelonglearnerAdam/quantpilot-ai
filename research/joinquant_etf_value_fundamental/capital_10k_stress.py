"""Fail-closed 10,000 CNY account stress report builder."""

from __future__ import annotations

from typing import Any, Mapping


CONSTRAINTS = {
    "initial_capital_cny": 10_000,
    "lot_size_shares": 100,
    "commission_rate": 0.0003,
    "minimum_commission_cny": 5.0,
    "one_way_slippage_rate": 0.001,
    "maximum_positions": 2,
    "rebalance_tolerance_net_asset_fraction": 0.10,
    "sell_before_buy": True,
    "fractional_shares_allowed": False,
}


def build_blocked_report(
    data_quality: Mapping[str, Any],
    walk_forward: Mapping[str, Any],
) -> dict[str, Any]:
    """Build the only valid report while the historical data gate is closed."""

    if data_quality.get("historical_value_backtest_authorized") is True:
        raise RuntimeError(
            "historical data gate passed; refusing to reuse the blocked 10k report"
        )
    findings = list(data_quality.get("blocking_findings", []))
    return {
        "schema_version": "1.0",
        "status": "not_executed_data_gate_failed",
        "constraints": dict(CONSTRAINTS),
        "data_gate": {
            "historical_value_backtest_authorized": False,
            "performance_results_generated": walk_forward.get(
                "performance_results_generated"
            )
            is True,
        },
        "continuous_account": {
            "status": "not_executed",
            "metrics": None,
            "orders": None,
            "unfilled_orders": None,
        },
        "reset_to_10k_each_window": {
            "status": "not_executed",
            "metrics": None,
            "orders": None,
            "unfilled_orders": None,
        },
        "cost_scenarios": {
            "1x": {"status": "not_executed", "metrics": None},
            "2x": {"status": "not_executed", "metrics": None},
            "3x": {"status": "not_executed", "metrics": None},
        },
        "average_idle_cash_percent": None,
        "whole_lot_unavailable_count": None,
        "minimum_commission_total_cny": None,
        "slippage_total_cny": None,
        "blocking_findings": findings,
        "performance_metrics_generated": False,
        "forward_observation_authorized": False,
        "real_money_allowed": False,
        "decision": (
            "历史时点成分、权重和公告日财务未达到80%门槛；"
            "禁止用残缺信号生成1万元连续账户或重置窗口收益"
        ),
    }

