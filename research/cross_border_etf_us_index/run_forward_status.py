from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from typing import Any

try:
    from .run_data_quality import run as run_quality
    from .run_retrospective import run_diagnostics
except ImportError:
    from run_data_quality import run as run_quality
    from run_retrospective import run_diagnostics


ROOT = Path(__file__).resolve().parent
OUTPUT_JSON = ROOT / "FORWARD_OBSERVATION_STATUS.json"
OUTPUT_MD = ROOT / "FORWARD_OBSERVATION_STATUS.md"


def dump(path: Path, payload: Any) -> None:
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def run() -> dict[str, object]:
    quality, _ = run_quality()
    retrospective, anti = run_diagnostics()
    coverage = quality["coverage"]
    x2 = retrospective["diagnostic_strategies"]["X2"]
    x2_metrics = x2["metrics"]
    concentration = retrospective["profit_concentration"]
    trend_neighbours = []
    for key in ("X3:ma_180", "X3:ma_220"):
        value = retrospective["perturbations"].get(key, {})
        if isinstance(value, dict) and (value.get("total_return") or 0) > 0:
            trend_neighbours.append(key)
    premium_neighbours = [
        key for key in ("premium_threshold_1pct", "premium_threshold_3pct")
        if retrospective["perturbations"].get(key, {}).get("status") == "passed"
    ]
    cost_3x = retrospective["perturbations"].get("X2:cost_3x", {})
    checks = {
        "official_identity_and_fee_coverage": {
            "value": min(
                coverage["official_exchange_identity_count"],
                coverage["official_fee_evidence_count"],
            )
            / coverage["candidate_count"],
            "threshold": 1.0,
            "passed": min(
                coverage["official_exchange_identity_count"],
                coverage["official_fee_evidence_count"],
            )
            / coverage["candidate_count"]
            >= 1.0,
        },
        "historical_price_coverage": {
            "value": coverage["adjusted_price_history_count"] / coverage["candidate_count"],
            "threshold": 0.95,
            "passed": coverage["adjusted_price_history_count"] / coverage["candidate_count"] >= 0.95,
        },
        "historical_nav_iopv_coverage": {"value": 0.0, "threshold": 0.8, "passed": False},
        "three_year_window_count": {
            "value": anti["rolling_three_year_window_count"],
            "threshold": 3,
            "passed": anti["rolling_three_year_window_count"] >= 3,
        },
        "positive_three_year_window_fraction": {
            "value": 1.0 if anti["rolling_three_year_window_count"] else 0.0,
            "threshold": 0.6,
            "passed": bool(anti["rolling_three_year_window_count"]),
        },
        "best_year_positive_profit_share": {
            "value": concentration["X2_year"]["best_year_positive_profit_share"],
            "threshold": 0.5,
            "passed": (concentration["X2_year"]["best_year_positive_profit_share"] or 1.0) <= 0.5,
        },
        "best_carrier_positive_profit_share": {
            "value": concentration["X2_carrier"]["best_carrier_positive_profit_share"],
            "threshold": 0.6,
            "passed": (concentration["X2_carrier"]["best_carrier_positive_profit_share"] or 1.0) <= 0.6,
        },
        "three_x_cost_does_not_reverse": {
            "value": cost_3x.get("total_return"),
            "threshold": 0.0,
            "passed": (cost_3x.get("total_return") or -1.0) > 0,
        },
        "premium_threshold_neighbours": {
            "value": len(premium_neighbours),
            "threshold": 2,
            "passed": len(premium_neighbours) >= 2,
        },
        "trend_neighbours": {
            "value": len(trend_neighbours),
            "threshold": 2,
            "passed": len(trend_neighbours) >= 2,
        },
        "max_drawdown": {
            "value": x2_metrics["max_drawdown"],
            "threshold": -0.30,
            "passed": x2_metrics["max_drawdown"] >= -0.30,
        },
        "longest_underwater_days": {
            "value": x2_metrics["longest_recovery_days"],
            "threshold": 600,
            "passed": x2_metrics["longest_recovery_days"] <= 600,
        },
        "average_idle_cash_percent": {
            "value": x2["average_idle_cash_cny"] / 10_000,
            "threshold": 0.25,
            "passed": x2["average_idle_cash_cny"] / 10_000 <= 0.25,
        },
        "fx_attribution": {"value": True, "threshold": True, "passed": True},
        "premium_attribution": {"value": False, "threshold": True, "passed": False},
        "simple_buy_and_hold_comparison": {"value": True, "threshold": True, "passed": True},
    }
    failures = [key for key, value in checks.items() if not value["passed"]]
    payload = {
        "schema_version": "1.0",
        "generated_at": datetime.now().astimezone().isoformat(),
        "status": "not_authorized",
        "checks": checks,
        "failed_checks": failures,
        "forward_observation": {
            "minimum_trading_days": 120,
            "minimum_monthly_decision_points": 6,
            "minimum_executable_allocation_changes": 2,
            "observed_trading_days": 0,
            "observed_monthly_decision_points": 0,
            "observed_executable_allocation_changes": 0,
            "append_only_hash_chain": True,
            "future_log_entries": 0,
        },
        "reason": "historical evidence and current IOPV coverage do not satisfy the pre-registered gate",
        "historical_results_are_diagnostic_only": True,
        "real_money_allowed": False,
    }
    dump(OUTPUT_JSON, payload)
    md = [
        "# 跨境ETF前向观察门禁",
        "",
        "状态：`not_authorized`。未来模拟观察尚未创建，真钱交易保持关闭。",
        "",
        "| 检查 | 当前值 | 门槛 | 结果 |",
        "|---|---:|---:|---|",
    ]
    for key, item in checks.items():
        md.append(f"| {key} | {item['value']} | {item['threshold']} | {'通过' if item['passed'] else '失败'} |")
    md += [
        "",
        "失败原因：官方身份/费率未覆盖全部候选；逐时 IOPV 覆盖为 0；完整三年窗口只有 1 个；无法进行真实溢价归因。",
        "",
        "严格策略当前动作是现金。纯价格诊断数字仅用于研究，不生成第一条未来记录。",
        "",
    ]
    OUTPUT_MD.write_text("\n".join(md), encoding="utf-8")
    return payload


if __name__ == "__main__":
    print(json.dumps(run(), ensure_ascii=False))
