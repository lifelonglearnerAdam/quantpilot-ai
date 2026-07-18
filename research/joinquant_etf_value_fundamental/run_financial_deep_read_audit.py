from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

try:
    from .financial_deep_read import REQUIRED_DEEP_TOPICS, audit_samples
except ImportError:
    from financial_deep_read import REQUIRED_DEEP_TOPICS, audit_samples


ROOT = Path(__file__).resolve().parent
INPUT = (
    ROOT
    / "ETF_FUNDAMENTAL_SNAPSHOTS"
    / "current_2026-06-30"
    / "official_manual_fact_samples.json"
)
OUTPUT_JSON = ROOT / "FINANCIAL_DEEP_READ_AUDIT.json"
OUTPUT_MD = ROOT / "FINANCIAL_DEEP_READ_AUDIT.md"


def run() -> dict[str, object]:
    payload = json.loads(INPUT.read_text(encoding="utf-8"))
    report = audit_samples(payload)
    report["generated_at"] = datetime.now().astimezone().isoformat()
    report["input"] = str(INPUT.relative_to(ROOT)).replace("\\", "/")
    OUTPUT_JSON.write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    write_markdown(report)
    return report


def write_markdown(report: dict[str, object]) -> None:
    topic_labels = {
        "revenue_profit_cash_alignment": "收入、利润与经营现金流",
        "receivables_and_inventory_growth": "应收与存货增长",
        "nonrecurring_profit_support": "非经常性损益",
        "capex_free_cash_flow_and_debt": "资本开支、自由现金流与债务",
        "goodwill_and_impairment": "商誉与减值",
        "customers_related_parties_and_guarantees": "客户、关联交易与担保",
        "audit_opinion_policy_and_auditor_changes": "审计意见、政策与审计机构变化",
        "management_risk_explanation_consistency": "管理层风险解释一致性",
    }
    rows = [
        "# 重点公司财报深读审计",
        "",
        f"生成时间：{report.get('generated_at', '')}",
        "",
        "结论：**核心事实抽样完成，完整历史深读失败关闭。**",
        "",
        f"当前有{report['company_count']}家公司、{report['sample_count']}份官方年报；其中{report['reports_with_four_core_facts']}份同时具有营业收入、归母净利润、扣非净利润和经营现金流的原文页码证据。",
        "",
        "这些样本来自当前代表性公司，不是四个指数2015—2026逐期前十大名单。历史成员和风险变化公司无法重建时，不能宣称完整深读，更不能把AI文字判断放进回测。",
        "",
        "## 主题覆盖",
        "",
        "| 主题 | 当前证据 | 历史信号资格 |",
        "|---|---|---|",
        "| 收入、利润与经营现金流 | 30份原文事实窗口及页码 | 否 |",
        "| 非经常性损益 | 30份扣非/归母事实窗口及页码 | 否 |",
        "| 审计意见 | 仅审计相关页位置，未逐份引用意见原文 | 否 |",
        "| 应收、存货、资本开支、债务、商誉、客户、关联交易、担保、管理层风险解释 | 未完成逐期结构化提取 | 否 |",
        "",
        "## 证据分类规则",
        "",
        "- `original_report_fact`：必须同时有原文、公告URL、文件SHA-256和页码。",
        "- `calculation`：必须列出输入和公式；当前报告不生成此类深读计算。",
        "- `inference`：只能作为解释，不得写成事实或进入历史信号。",
        "- `uncertain`：来源或页码缺失时必须如此标注。",
        "",
        "## 样本索引",
        "",
        "| 公司 | 报告期 | 公告日 | 核心事实 | 原文页 | 审计页 | 来源 |",
        "|---|---|---|---:|---:|---:|---|",
    ]
    for item in report["samples"]:
        rows.append(
            f"| {item['security_code']} {item['security_name']} | {item['report_period']} | "
            f"{item['first_announcement_date']} | {item['valid_core_fact_count']}/4 | "
            f"{item['fact_page']} | {item['auditor_page']} | [官方PDF]({item['source_url']}) |"
        )
    rows.extend(
        [
            "",
            "`full_deep_read_completed=false`；`historical_signal_eligible=false`；`ai_text_enters_backtest=false`。",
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
                "sample_count": result["sample_count"],
                "reports_with_four_core_facts": result[
                    "reports_with_four_core_facts"
                ],
                "full_deep_read_completed": result["full_deep_read_completed"],
                "historical_signal_eligible": result["historical_signal_eligible"],
            },
            ensure_ascii=False,
        )
    )

