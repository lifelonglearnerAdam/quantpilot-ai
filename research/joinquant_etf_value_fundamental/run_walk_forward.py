from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

try:
    from .anti_overfit import build_blocked_report as build_blocked_anti_overfit_report
except ImportError:
    from anti_overfit import build_blocked_report as build_blocked_anti_overfit_report


ROOT = Path(__file__).resolve().parent
DATA_QUALITY = ROOT / "results" / "data_quality.json"
OUTPUT_JSON = ROOT / "WALK_FORWARD_REPORT.json"
OUTPUT_MD = ROOT / "WALK_FORWARD_REPORT.md"
STRUCTURES = ("F1", "F2", "F3")
BENCHMARKS = ("现金", "510300买入持有", "ETF池等权低频再平衡", "旧失败动量V1")
PERTURBATIONS = (
    "财报再延迟一个交易日",
    "成交再延迟一天",
    "成本2倍",
    "成本3倍",
    "趋势180日",
    "趋势220日",
    "动量189日",
    "动量315日",
    "删除最佳年份",
    "删除贡献最佳ETF",
    "替换同类ETF",
    "第二来源抽样复算",
)


def build_report(data_quality: dict[str, object]) -> dict[str, object]:
    authorized = data_quality.get("historical_value_backtest_authorized") is True
    if authorized:
        raise RuntimeError("data gate passed but the walk-forward engine must be run explicitly; refusing to reuse a blocked report")
    fundamental = data_quality.get("fundamental_data", {})
    structure_results = {
        name: {
            "status": "not_executed_data_gate_failed",
            "performance_metrics": None,
            "orders": None,
            "reason": "历史成分权重或按公告日对齐的财务覆盖低于锁定的80%门槛",
        }
        for name in STRUCTURES
    }
    lock_verified = data_quality.get("research_lock", {}).get("passed") is True
    anti_overfit = build_blocked_anti_overfit_report(data_quality, lock_verified=lock_verified)
    return {
        "schema_version": "1.0",
        "generated_at": datetime.now().astimezone().isoformat(),
        "historical_period": "2015-01-01/2026-07-17",
        "historical_period_is_retrospective_only": True,
        "performance_results_generated": False,
        "data_gate": {
            "historical_value_backtest_authorized": False,
            "weight_coverage": fundamental.get("weight_coverage", 0),
            "required_weight_coverage": fundamental.get("required_weight_coverage", 0.8),
            "point_in_time_financial_observations": fundamental.get("point_in_time_financial_observations", 0),
            "blocking_findings": data_quality.get("blocking_findings", []),
        },
        "structures": structure_results,
        "benchmarks": {
            name: {"status": "not_executed", "performance_metrics": None}
            for name in BENCHMARKS
        },
        "rolling_windows": [],
        "perturbations": {
            name: {"status": "not_executed", "result": None}
            for name in PERTURBATIONS
        },
        "capital_10k_stress": {
            "status": "not_executed",
            "continuous_account_metrics": None,
            "reset_each_window_metrics": None,
            "idle_cash_metrics": None,
        },
        "anti_overfit": anti_overfit,
        "forward_gate_passed": False,
        "forward_observation_authorized": False,
        "real_money_allowed": False,
        "decision": "数据证据不足，禁止生成价值收益回测，F1/F2/F3均不得进入未来模拟观察",
    }


def write_report(payload: dict[str, object]) -> None:
    OUTPUT_JSON.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    gate = payload["data_gate"]
    rows = [
        "# 历史滚动验证报告",
        "",
        f"生成时间：{payload['generated_at']}",
        "",
        "## 结论",
        "",
        "**数据不足，验证未运行。没有生成任何F1/F2/F3或基准收益数字。**",
        "",
        "这不是策略失败或成功的收益结论，而是更早一层的数据证据门禁结论：当前无法证明历史时点的成分、权重和当时可见财务版本足够完整，因此计算收益会制造不可审计的精确感。",
        "",
        "## 数据门禁",
        "",
        f"- 历史权重覆盖：{gate['weight_coverage']:.0%}；锁定门槛：{gate['required_weight_coverage']:.0%}。",
        f"- 时间点正确财务记录：{gate['point_in_time_financial_observations']}。",
        "- 历史区间2015—2026只属于回顾性证据；2023—2026不能再次宣称为未见样本。",
        "",
        "## 未运行项目",
        "",
        "| 项目 | 状态 | 收益指标 |",
        "|---|---|---|",
    ]
    rows.extend(f"| {name} | 数据门禁失败，未运行 | 无 |" for name in STRUCTURES)
    rows.extend(f"| 基准：{name} | 未运行 | 无 |" for name in BENCHMARKS)
    rows.extend([
        "",
        "固定的滚动三年窗口、1万元整手/最低佣金压力、成本2倍/3倍、公告延迟、参数邻域、删除最佳年份和第二来源扰动均未运行。它们不会被空值或合成数据替代。",
        "",
        "## 阻断项",
        "",
    ])
    rows.extend(f"- {item}" for item in gate["blocking_findings"])
    rows.extend([
        "",
        "## 下一步门禁",
        "",
        "只有历史成分/权重与按公告日可见财务均达到锁定覆盖率，且数据错误为零，才能重新生成本报告。报告生成器在门禁转为通过时会拒绝复用当前的空报告，防止把旧状态误当新验证。",
        "",
    ])
    OUTPUT_MD.write_text("\n".join(rows), encoding="utf-8")


if __name__ == "__main__":
    quality = json.loads(DATA_QUALITY.read_text(encoding="utf-8"))
    report = build_report(quality)
    write_report(report)
    print(json.dumps({
        "performance_results_generated": report["performance_results_generated"],
        "forward_observation_authorized": report["forward_observation_authorized"],
        "decision": report["decision"],
    }, ensure_ascii=False))
