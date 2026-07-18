from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

try:
    from .completion_audit import audit
except ImportError:
    from completion_audit import audit


ROOT = Path(__file__).resolve().parent
OUTPUT_JSON = ROOT / "FINAL_RESEARCH_AUDIT.json"
OUTPUT_MD = ROOT / "FINAL_RESEARCH_AUDIT.md"


def run() -> dict[str, object]:
    report = audit()
    report["generated_at"] = datetime.now().astimezone().isoformat()
    OUTPUT_JSON.write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    write_markdown(report)
    return report


def write_markdown(report: dict[str, object]) -> None:
    rows = [
        "# ETF基本面价值增强最终交付审计",
        "",
        f"生成时间：{report.get('generated_at', '')}",
        "",
        "结论：**研究以否定性结论完成。没有策略候选获得历史回测、未来模拟或实盘资格。**"
        if report["passed"]
        else "结论：**交付审计未通过，研究仍不完整。**",
        "",
        "数据门禁失败是预注册的合法停止条件，不是策略0收益。历史权重覆盖为0%、公告日财务记录为0，因此所有收益、回撤、Sharpe、订单和贡献数字均保持空值。",
        "",
        "## 逐项审计",
        "",
        "| 要求 | 满足 | 状态 | 主要证据 |",
        "|---|---|---|---|",
    ]
    for item in report["requirements"]:
        rows.append(
            f"| {item['requirement']} | {'是' if item['satisfied'] else '否'} | "
            f"`{item['status']}` | {'；'.join(item['evidence'])} |"
        )
    rows.extend(
        [
            "",
            "## 最终边界",
            "",
            "- 候选策略：无。F1/F2/F3均未被允许生成历史绩效。",
            "- 未来观察：未启动，日志0条；若以后补齐数据，必须重新审计，不能修改冻结规则。",
            "- 稳定性：未宣称。2023—2026不能重新命名为未见样本。",
            "- 真实资金：永久未授权；未连接券商。",
            "- 私人数据：聚宽导出、原始财报和规范化全量文件均在Git忽略目录。",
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
                "passed": result["passed"],
                "candidate_selected": result["candidate_selected"],
                "forward_observation_authorized": result[
                    "forward_observation_authorized"
                ],
                "real_money_allowed": result["real_money_allowed"],
            },
            ensure_ascii=False,
        )
    )

