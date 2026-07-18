"""Evidence classification and scope audit for financial-report deep reads."""

from __future__ import annotations

from typing import Any, Mapping


CORE_FACT_FIELDS = (
    "revenue",
    "net_profit_parent",
    "net_profit_after_nonrecurring",
    "operating_cash_flow",
)

REQUIRED_DEEP_TOPICS = (
    "revenue_profit_cash_alignment",
    "receivables_and_inventory_growth",
    "nonrecurring_profit_support",
    "capex_free_cash_flow_and_debt",
    "goodwill_and_impairment",
    "customers_related_parties_and_guarantees",
    "audit_opinion_policy_and_auditor_changes",
    "management_risk_explanation_consistency",
)


def original_fact(
    text: object,
    *,
    source_url: object,
    source_sha256: object,
    page: object,
) -> dict[str, object]:
    valid = (
        isinstance(text, str)
        and bool(text.strip())
        and isinstance(source_url, str)
        and source_url.startswith("http")
        and isinstance(source_sha256, str)
        and len(source_sha256) == 64
        and isinstance(page, int)
        and page > 0
    )
    return {
        "classification": "original_report_fact" if valid else "uncertain",
        "text": text if valid else None,
        "source_url": source_url if valid else None,
        "source_sha256": source_sha256 if valid else None,
        "page": page if valid else None,
        "valid": valid,
    }


def audit_sample(sample: Mapping[str, Any]) -> dict[str, object]:
    windows = sample.get("fact_evidence_windows")
    windows = windows if isinstance(windows, Mapping) else {}
    facts = {
        field: original_fact(
            windows.get(field),
            source_url=sample.get("source_url"),
            source_sha256=sample.get("source_sha256"),
            page=sample.get("fact_page"),
        )
        for field in CORE_FACT_FIELDS
    }
    valid_facts = sum(item["valid"] is True for item in facts.values())
    topic_status = {
        "revenue_profit_cash_alignment": (
            "source_fact_available" if all(facts[field]["valid"] for field in ("revenue", "net_profit_parent", "operating_cash_flow")) else "missing"
        ),
        "nonrecurring_profit_support": (
            "source_fact_available"
            if facts["net_profit_parent"]["valid"]
            and facts["net_profit_after_nonrecurring"]["valid"]
            else "missing"
        ),
        "receivables_and_inventory_growth": "not_extracted",
        "capex_free_cash_flow_and_debt": "not_extracted",
        "goodwill_and_impairment": "not_extracted",
        "customers_related_parties_and_guarantees": "not_extracted",
        "audit_opinion_policy_and_auditor_changes": (
            "location_only_no_quoted_opinion"
            if isinstance(sample.get("auditor_page"), int)
            else "missing"
        ),
        "management_risk_explanation_consistency": "not_extracted",
    }
    return {
        "security_code": sample.get("security_code"),
        "security_name": sample.get("security_name"),
        "index_code_at_selection": sample.get("index_code"),
        "report_period": sample.get("report_period"),
        "first_announcement_date": sample.get("first_announcement_date"),
        "available_date_estimate": sample.get("available_date_estimate"),
        "source_url": sample.get("source_url"),
        "source_sha256": sample.get("source_sha256"),
        "fact_page": sample.get("fact_page"),
        "auditor_page": sample.get("auditor_page"),
        "consolidated_balance_sheet_page": sample.get(
            "consolidated_balance_sheet_page"
        ),
        "facts": facts,
        "valid_core_fact_count": valid_facts,
        "required_core_fact_count": len(CORE_FACT_FIELDS),
        "topic_status": topic_status,
        "historical_signal_eligible": False,
        "ai_text_enters_backtest": False,
    }


def audit_samples(payload: Mapping[str, Any]) -> dict[str, object]:
    samples = payload.get("samples")
    samples = samples if isinstance(samples, list) else []
    audited = [audit_sample(item) for item in samples if isinstance(item, Mapping)]
    companies = sorted({str(item["security_code"]) for item in audited})
    full_core = sum(
        item["valid_core_fact_count"] == item["required_core_fact_count"]
        for item in audited
    )
    return {
        "schema_version": "1.0",
        "status": "partial_evidence_historical_deep_read_blocked",
        "sample_count": len(audited),
        "company_count": len(companies),
        "company_codes": companies,
        "reports_with_four_core_facts": full_core,
        "required_deep_topics": list(REQUIRED_DEEP_TOPICS),
        "historical_top_ten_membership_reconstructed": False,
        "risk_change_selection_reconstructed": False,
        "full_deep_read_completed": False,
        "historical_signal_eligible": False,
        "ai_text_enters_backtest": False,
        "samples": audited,
        "decision": (
            "30份官方年报可支持核心事实抽样，但不能替代四个指数逐期前十大和风险变化公司深读；"
            "未提取主题保持缺失，AI文字不进入回测"
        ),
    }

