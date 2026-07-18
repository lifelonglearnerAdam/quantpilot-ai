# coding: utf-8
"""
QuantPilot ETF 基本面研究数据复核入口。

使用位置：聚宽研究环境，而不是实盘策略环境。
本文件只读取历史成分、月度权重和报告期财务版本，不下单、不连接券商、不保存凭证。
复核不通过时会明确输出失败原因，不能用当前成分回填过去。
"""

from __future__ import print_function

import hashlib
import json
from datetime import date, datetime

from jqdata import finance
from jqdata import get_index_stocks, get_index_weights, query


INDEX_IDS = ["000300.XSHG", "000905.XSHG", "000015.XSHG", "399006.XSHE"]
CHECK_DATES = ["2015-06-30", "2018-06-29", "2021-06-30", "2023-12-29", "2026-06-30"]


def 日期(value):
    """把聚宽返回的 date/Timestamp 转成可审计的 yyyy-mm-dd。"""
    if hasattr(value, "date") and not isinstance(value, date):
        value = value.date()
    return value.isoformat() if hasattr(value, "isoformat") else str(value)[:10]


def 权重检查(index_id, query_date):
    """拒绝最近日期回退到未来的情况，并检查成分集合交集。"""
    result = {"index_id": index_id, "query_date": query_date, "passed": False, "errors": []}
    weights = get_index_weights(index_id, date=query_date)
    stocks = set(str(code) for code in get_index_stocks(index_id, date=query_date))
    if weights is None or len(weights) == 0:
        result["errors"].append("没有返回权重行")
        return result
    if "date" not in weights.columns or "weight" not in weights.columns:
        result["errors"].append("权重返回缺少 date 或 weight 字段")
        return result
    returned_dates = sorted(set(日期(value) for value in weights["date"].dropna()))
    result["returned_dates"] = returned_dates
    result["row_count"] = int(len(weights))
    result["weight_sum"] = float(weights["weight"].sum())
    result["weight_rows_sha256"] = hashlib.sha256(weights.sort_index().to_csv().encode("utf-8")).hexdigest()
    if any(value > query_date for value in returned_dates):
        result["errors"].append("接口返回了晚于查询日的最近权重快照，拒绝未来数据")
    weight_codes = set(str(code) for code in weights.index)
    if "code" in weights.columns:
        weight_codes = set(str(code) for code in weights["code"])
    intersection = weight_codes & stocks
    result["constituent_count"] = len(stocks)
    result["weight_code_count"] = len(weight_codes)
    result["constituent_coverage"] = len(intersection) / float(len(weight_codes)) if weight_codes else 0.0
    if result["constituent_coverage"] < 0.95:
        result["errors"].append("权重代码与历史成分交集低于95%")
    result["passed"] = len(result["errors"]) == 0
    return result


def 财务版本检查():
    """检查报告期表是否暴露公告日和修订身份，不使用 get_fundamentals 的最新修订值。"""
    table = finance.STK_INCOME_STATEMENT
    fields = [
        table.company_name,
        table.code,
        table.pub_date,
        table.source_id,
        table.start_date,
        table.end_date,
        table.report_date,
        table.report_type,
        table.total_operating_revenue,
        table.np_parent_company_owners,
    ]
    query_object = query(*fields).filter(
        table.code == "300080.XSHE",
        table.end_date == "2019-03-31",
    ).limit(200)
    frame = finance.run_query(query_object)
    required = ["pub_date", "source_id", "end_date", "report_type"]
    missing = [name for name in required if name not in frame.columns]
    publication_dates = sorted(set(日期(value) for value in frame["pub_date"].dropna())) if "pub_date" in frame.columns else []
    return {
        "example": "300080.XSHE / 2019-03-31",
        "row_count": int(len(frame)),
        "columns": list(frame.columns),
        "publication_dates": publication_dates,
        "missing_identity_columns": missing,
        "multiple_publication_dates": len(publication_dates) >= 2,
        "passed": len(frame) > 0 and not missing and len(publication_dates) >= 2,
    }


def main():
    audits = []
    for index_id in INDEX_IDS:
        for query_date in CHECK_DATES:
            try:
                audits.append(权重检查(index_id, query_date))
            except Exception as error:
                audits.append({
                    "index_id": index_id,
                    "query_date": query_date,
                    "passed": False,
                    "errors": ["%s: %s" % (type(error).__name__, error)],
                })
    try:
        finance_audit = 财务版本检查()
    except Exception as error:
        finance_audit = {"passed": False, "errors": ["%s: %s" % (type(error).__name__, error)]}
    result = {
        "schema_version": "1.0",
        "generated_at": datetime.now().astimezone().isoformat(),
        "index_audits": audits,
        "financial_revision_audit": finance_audit,
        "all_index_probes_passed": all(item["passed"] for item in audits),
        "financial_revision_probe_passed": finance_audit["passed"],
        "historical_value_backtest_authorized": False,
        "real_money_allowed": False,
        "credentials_saved": False,
        "decision": "复核清单本身不授权回测；本地导入器仍需达到80%历史权重覆盖和公告日财务覆盖",
    }
    text = json.dumps(result, ensure_ascii=False, indent=2, default=str)
    print("QUANTPILOT_RESEARCH_VERIFIER=" + text)
    try:
        write_file("quantpilot_value_verifier.json", text, append=False)
    except NameError:
        # 聚宽研究环境通常提供 write_file；没有时只打印，避免写入未知位置。
        pass


if __name__ == "__main__":
    main()
