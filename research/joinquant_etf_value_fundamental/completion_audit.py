"""Requirement-by-requirement completion audit for the negative research result."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

try:
    from .forward_observation import file_sha256
    from .integrity import verify_research_lock
except ImportError:
    from forward_observation import file_sha256
    from integrity import verify_research_lock


ROOT = Path(__file__).resolve().parent
REPOSITORY = ROOT.parents[1]

REQUIRED_ARTIFACTS = (
    "VALUE_RESEARCH_PROTOCOL.md",
    "DATA_SOURCE_REGISTRY.md",
    "DATA_QUALITY_REPORT.md",
    "DATA_QUALITY_REPORT.json",
    "FINANCIAL_STATEMENT_METHOD.md",
    "ETF_FUNDAMENTAL_SNAPSHOTS/current_2026-06-30/official_manual_fact_samples.json",
    "FINANCIAL_DEEP_READ_AUDIT.md",
    "FINANCIAL_DEEP_READ_AUDIT.json",
    "FUND_AND_INDEX_AUDIT.md",
    "WALK_FORWARD_REPORT.md",
    "WALK_FORWARD_REPORT.json",
    "CAPITAL_10K_STRESS_REPORT.md",
    "CAPITAL_10K_STRESS_REPORT.json",
    "ANTI_OVERFIT_PROTOCOL.md",
    "results/ANTI_OVERFIT_REPORT.md",
    "results/ANTI_OVERFIT_REPORT.json",
    "FORWARD_GATE.json",
    "FORWARD_GATE.sha256",
    "FORWARD_OBSERVATION_STATUS.md",
    "FORWARD_OBSERVATION_STATUS.json",
    "JOINQUANT_RESEARCH_VERIFIER.py",
    "JOINQUANT_EXPORT_RUNBOOK.md",
    "BEGINNER_RESEARCH_REPORT.html",
    "LEGACY_RESEARCH_INTEGRITY.json",
    "RESEARCH_LOCK.json",
    "RESEARCH_LOCK.sha256",
)


def load_json(path: str) -> dict[str, Any]:
    value = json.loads((ROOT / path).read_text(encoding="utf-8"))
    if not isinstance(value, dict):
        raise ValueError(f"{path} root must be an object")
    return value


def result(
    requirement: str,
    satisfied: bool,
    status: str,
    evidence: list[str],
) -> dict[str, object]:
    return {
        "requirement": requirement,
        "satisfied": satisfied,
        "status": status,
        "evidence": evidence,
    }


def audit() -> dict[str, object]:
    missing = [path for path in REQUIRED_ARTIFACTS if not (ROOT / path).exists()]
    quality = load_json("DATA_QUALITY_REPORT.json")
    walk = load_json("WALK_FORWARD_REPORT.json")
    capital = load_json("CAPITAL_10K_STRESS_REPORT.json")
    anti = load_json("results/ANTI_OVERFIT_REPORT.json")
    forward = load_json("FORWARD_OBSERVATION_STATUS.json")
    deep = load_json("FINANCIAL_DEEP_READ_AUDIT.json")
    fund = load_json("results/fund_and_index_audit.json")
    lock = verify_research_lock()
    gate_hash = file_sha256(ROOT / "FORWARD_GATE.json")
    expected_gate_hash = (ROOT / "FORWARD_GATE.sha256").read_text(
        encoding="utf-8"
    ).split()[0]
    gitignore = (REPOSITORY / ".gitignore").read_text(encoding="utf-8")

    structure_metrics_null = all(
        item.get("performance_metrics") is None
        for item in walk.get("structures", {}).values()
    )
    benchmark_metrics_null = all(
        item.get("performance_metrics") is None
        for item in walk.get("benchmarks", {}).values()
    )
    anti_metrics_null = anti.get("performance_metrics") is None and all(
        item.get("metrics") is None for item in anti.get("checks", {}).values()
    )
    no_fake_results = (
        walk.get("performance_results_generated") is False
        and structure_metrics_null
        and benchmark_metrics_null
        and walk.get("rolling_windows") == []
        and capital.get("performance_metrics_generated") is False
        and capital.get("continuous_account", {}).get("metrics") is None
        and capital.get("reset_to_10k_each_window", {}).get("metrics") is None
        and anti.get("historical_results_generated") is False
        and anti_metrics_null
    )
    private_patterns = (
        "research/joinquant_etf_value_fundamental/data/manual_reports/",
        "research/joinquant_etf_value_fundamental/data/manual_joinquant_export/",
        "research/joinquant_etf_value_fundamental/data/private_joinquant/",
    )
    privacy_passed = all(pattern in gitignore for pattern in private_patterns)
    terminal_flags = (
        quality.get("historical_value_backtest_authorized") is False
        and walk.get("forward_observation_authorized") is False
        and capital.get("forward_observation_authorized") is False
        and anti.get("forward_observation_authorized") is False
        and forward.get("forward_observation_authorized") is False
        and forward.get("log_entries") == 0
        and forward.get("simulation_account_created") is False
        and forward.get("broker_connection_authorized") is False
        and forward.get("real_money_allowed") is False
    )
    fundamental = quality.get("fundamental_data", {})
    manual_sample_passed = (
        fundamental.get("official_manual_samples_completed", 0) >= 30
        and fundamental.get("official_manual_sample_visual_review_complete") is True
    )
    historical_data_failed = (
        fundamental.get("weight_coverage") == 0
        and fundamental.get("point_in_time_financial_observations") == 0
        and quality.get("historical_value_backtest_authorized") is False
        and len(quality.get("blocking_findings", [])) > 0
    )

    requirements = [
        result(
            "旧ETF动量负面研究和新预注册协议保持锁定",
            lock.get("passed") is True,
            "passed" if lock.get("passed") else "failed",
            ["integrity.py", "RESEARCH_LOCK.json", "LEGACY_RESEARCH_INTEGRITY.json"],
        ),
        result(
            "全部命名交付物存在",
            not missing,
            "passed" if not missing else "missing_artifacts",
            list(REQUIRED_ARTIFACTS),
        ),
        result(
            "真实来源注册、行情审计和第二来源差异披露",
            quality.get("market_data", {}).get("passed") is True,
            "passed_market_data_with_documented_source_disagreement",
            ["DATA_SOURCE_REGISTRY.md", "DATA_QUALITY_REPORT.md"],
        ),
        result(
            "历史指数成分/权重和公告日财务重建",
            historical_data_failed,
            "completed_fail_closed_zero_coverage",
            [
                "DATA_QUALITY_REPORT.json: weight_coverage=0",
                "DATA_QUALITY_REPORT.json: point_in_time_financial_observations=0",
                "JOINQUANT_EXPORT_RUNBOOK.md",
            ],
        ),
        result(
            "至少10家公司×3期官方财报人工抽样与视觉复核",
            manual_sample_passed,
            "passed",
            ["OFFICIAL_FINANCIAL_FACT_SAMPLE.md", "official_manual_fact_samples.json"],
        ),
        result(
            "重点公司财报深读和证据分类",
            deep.get("sample_count") == 30
            and deep.get("reports_with_four_core_facts") == 30
            and deep.get("historical_signal_eligible") is False,
            "representative_facts_passed_full_history_fail_closed",
            ["FINANCIAL_DEEP_READ_AUDIT.md", "FINANCIAL_STATEMENT_METHOD.md"],
        ),
        result(
            "基金载体、指数质量和QDII适用边界",
            bool(fund) and fund.get("fund_and_index_audit_passed") is False,
            "completed_with_blocking_findings",
            ["FUND_AND_INDEX_AUDIT.md", "results/fund_and_index_audit.json"],
        ),
        result(
            "F1/F2/F3仅三个结构已预注册并接受失败关闭",
            set(walk.get("structures", {})) == {"F1", "F2", "F3"}
            and structure_metrics_null,
            "implemented_not_executed_by_data_gate",
            ["VALUE_RESEARCH_PROTOCOL.md", "structures.py", "WALK_FORWARD_REPORT.json"],
        ),
        result(
            "滚动前推、扰动和反过拟合流程",
            walk.get("rolling_windows") == []
            and len(walk.get("perturbations", {})) == 12
            and anti.get("status") == "not_executed_data_gate_failed",
            "completed_fail_closed_before_performance",
            ["WALK_FORWARD_REPORT.json", "ANTI_OVERFIT_PROTOCOL.md"],
        ),
        result(
            "1万元整手、最低佣金、滑点和重置窗口专项",
            capital.get("status") == "not_executed_data_gate_failed"
            and capital.get("constraints", {}).get("initial_capital_cny") == 10_000
            and capital.get("constraints", {}).get("lot_size_shares") == 100,
            "completed_fail_closed_before_orders",
            ["CAPITAL_10K_STRESS_REPORT.json", "execution.py"],
        ),
        result(
            "未来模拟门禁已冻结、哈希匹配且日志只追加",
            gate_hash == expected_gate_hash
            and forward.get("forward_gate_hash_verified") is True
            and forward.get("log_policy") == "append_only_sha256_chain"
            and forward.get("log_entries") == 0,
            "passed_closed_not_started",
            ["FORWARD_GATE.json", "FORWARD_GATE.sha256", "forward_observation.py"],
        ),
        result(
            "没有用缺失数据生成虚假收益或订单",
            no_fake_results,
            "passed",
            [
                "WALK_FORWARD_REPORT.json",
                "CAPITAL_10K_STRESS_REPORT.json",
                "results/ANTI_OVERFIT_REPORT.json",
            ],
        ),
        result(
            "个人导出和规范化研究数据默认不公开",
            privacy_passed,
            "passed",
            [".gitignore", "JOINQUANT_EXPORT_RUNBOOK.md"],
        ),
        result(
            "小白报告明确可信、不可信和模拟盘资格",
            (ROOT / "BEGINNER_RESEARCH_REPORT.html").exists()
            and terminal_flags,
            "passed_negative_conclusion",
            ["BEGINNER_RESEARCH_REPORT.html", "FORWARD_OBSERVATION_STATUS.md"],
        ),
    ]
    passed = all(item["satisfied"] is True for item in requirements)
    return {
        "schema_version": "1.0",
        "status": "negative_research_complete" if passed else "incomplete",
        "passed": passed,
        "research_outcome": (
            "data_gate_failed_no_candidate_evaluated"
            if passed
            else "completion_not_proven"
        ),
        "candidate_selected": None,
        "historical_value_backtest_authorized": False,
        "performance_results_generated": False,
        "forward_observation_authorized": False,
        "forward_observation_started": False,
        "strategy_stability_claimed": False,
        "real_money_allowed": False,
        "missing_artifacts": missing,
        "requirements": requirements,
        "decision": (
            "研究以否定性结论完成：数据证据未达到预注册门槛，没有候选获得历史回测、未来模拟或实盘资格"
            if passed
            else "交付审计未通过，研究仍不完整"
        ),
    }

