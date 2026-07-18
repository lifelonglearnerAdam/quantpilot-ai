from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

try:
    from .capital_10k_stress import build_blocked_report
except ImportError:
    from capital_10k_stress import build_blocked_report


ROOT = Path(__file__).resolve().parent
QUALITY_PATH = ROOT / "results" / "data_quality.json"
WALK_PATH = ROOT / "WALK_FORWARD_REPORT.json"
OUTPUT_JSON = ROOT / "CAPITAL_10K_STRESS_REPORT.json"
OUTPUT_MD = ROOT / "CAPITAL_10K_STRESS_REPORT.md"


def run() -> dict[str, object]:
    quality = json.loads(QUALITY_PATH.read_text(encoding="utf-8"))
    walk = json.loads(WALK_PATH.read_text(encoding="utf-8"))
    report = build_blocked_report(quality, walk)
    report["generated_at"] = datetime.now().astimezone().isoformat()
    OUTPUT_JSON.write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    write_markdown(report)
    return report


def write_markdown(report: dict[str, object]) -> None:
    constraints = report["constraints"]
    rows = [
        "# 1万元账户专项压力报告",
        "",
        f"生成时间：{report.get('generated_at', '')}",
        "",
        "结论：**数据门禁失败，专项压力未运行；没有收益、回撤或订单数字。**",
        "",
        "这不是0收益，而是禁止计算。用不完整历史成分和财务信号生成1万元曲线，会把数据缺口伪装成可执行结果。",
        "",
        "## 已冻结交易约束",
        "",
        f"- 初始资金：{constraints['initial_capital_cny']:,}元。",
        f"- 整手：{constraints['lot_size_shares']}份；不允许小数份额。",
        f"- 佣金：万三，最低{constraints['minimum_commission_cny']:.0f}元。",
        f"- 单边滑点：{constraints['one_way_slippage_rate']:.2%}。",
        f"- 最大持仓：{constraints['maximum_positions']}只；净值偏差不足{constraints['rebalance_tolerance_net_asset_fraction']:.0%}不调仓。",
        "- 先卖后买；停牌、涨跌停、无开盘价和不足一手必须记为未成交。",
        "",
        "## 未运行结果",
        "",
        "| 场景 | 状态 | 收益/回撤 | 订单 |",
        "|---|---|---|---|",
        "| 连续1万元账户 | 未运行 | 无 | 无 |",
        "| 每个三年窗口重置1万元 | 未运行 | 无 | 无 |",
        "| 成本1倍/2倍/3倍 | 未运行 | 无 | 无 |",
        "",
        "## 阻断项",
        "",
    ]
    rows.extend(f"- {item}" for item in report["blocking_findings"])
    rows.extend(
        [
            "",
            "`forward_observation_authorized=false`；`real_money_allowed=false`。",
            "",
        ]
    )
    OUTPUT_MD.write_text("\n".join(rows), encoding="utf-8")


if __name__ == "__main__":
    result = run()
    print(
        json.dumps(
            {
                "status": result["status"],
                "performance_metrics_generated": result[
                    "performance_metrics_generated"
                ],
                "forward_observation_authorized": result[
                    "forward_observation_authorized"
                ],
            },
            ensure_ascii=False,
        )
    )

