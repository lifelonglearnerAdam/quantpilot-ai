from __future__ import annotations

import hashlib
import json
from datetime import date, datetime
from typing import Any


INDEX_IDS = ("000300.XSHG", "000905.XSHG", "000015.XSHG", "399006.XSHE")
PROBE_DATES = ("2015-06-30", "2018-06-29", "2021-06-30", "2023-12-29", "2026-06-30")


def iso_date(value: Any) -> str:
    if hasattr(value, "date") and not isinstance(value, date):
        value = value.date()
    return value.isoformat() if hasattr(value, "isoformat") else str(value)[:10]


def _codes(frame: Any) -> set[str]:
    if "code" in frame.columns:
        return set(frame["code"].astype(str))
    return set(frame.index.astype(str))


def audit_weight_frame(index_id: str, query_date: str, weights: Any, stocks: list[str]) -> dict[str, object]:
    result: dict[str, object] = {
        "index_id": index_id,
        "query_date": query_date,
        "passed": False,
        "errors": [],
    }
    if weights is None or weights.empty:
        result["errors"].append("no weight rows returned")
        return result
    missing = sorted({"date", "weight"} - set(weights.columns))
    if missing:
        result["errors"].append(f"missing required columns: {missing}")
        return result

    returned_dates = sorted({iso_date(value) for value in weights["date"].dropna()})
    result["returned_dates"] = returned_dates
    result["row_count"] = int(len(weights))
    result["weight_sum"] = round(float(weights["weight"].sum()), 8)
    result["rows_sha256"] = hashlib.sha256(
        weights.sort_index().to_csv(index=True).encode("utf-8")
    ).hexdigest()
    if not returned_dates:
        result["errors"].append("returned rows do not expose their actual snapshot date")
    if any(returned > query_date for returned in returned_dates):
        result["errors"].append("nearest-date fallback returned a future weight snapshot")

    weight_codes = _codes(weights)
    stock_codes = set(map(str, stocks))
    intersection = weight_codes & stock_codes
    result.update({
        "weight_code_count": len(weight_codes),
        "constituent_code_count": len(stock_codes),
        "intersection_count": len(intersection),
        "weight_code_coverage_by_constituents": (
            round(len(intersection) / len(weight_codes), 8) if weight_codes else 0.0
        ),
        "only_in_weights_sample": sorted(weight_codes - stock_codes)[:20],
        "only_in_constituents_sample": sorted(stock_codes - weight_codes)[:20],
    })
    if weight_codes and len(intersection) / len(weight_codes) < 0.95:
        result["errors"].append("historical constituent list covers less than 95% of weight rows")
    result["passed"] = not result["errors"]
    return result


def _existing_fields(table: Any, names: tuple[str, ...]) -> list[Any]:
    return [getattr(table, name) for name in names if hasattr(table, name)]


def audit_financial_revision_identity(jq: Any, finance: Any) -> dict[str, object]:
    table = finance.STK_INCOME_STATEMENT
    requested_names = (
        "company_name",
        "code",
        "pub_date",
        "source_id",
        "start_date",
        "end_date",
        "report_date",
        "report_type",
        "total_operating_revenue",
        "np_parent_company_owners",
    )
    fields = _existing_fields(table, requested_names)
    available = [getattr(field, "name", str(field)) for field in fields]
    result: dict[str, object] = {
        "example": "300080.XSHE / report period ending 2019-03-31",
        "requested_fields_found": available,
        "passed": False,
        "errors": [],
    }
    required = {"code", "pub_date", "source_id", "end_date", "report_type"}
    if not required.issubset(set(available)):
        result["errors"].append("report-period table does not expose every required revision identity field")
        return result
    query_object = jq.query(*fields).filter(
        table.code == "300080.XSHE",
        table.end_date == "2019-03-31",
    ).limit(200)
    frame = finance.run_query(query_object)
    result["row_count"] = int(len(frame))
    if frame.empty:
        result["errors"].append("official documentation revision example returned no rows")
        return result
    result["publication_dates"] = sorted({iso_date(value) for value in frame["pub_date"].dropna()})
    result["source_ids"] = sorted({str(value) for value in frame["source_id"].dropna()})
    result["report_types"] = sorted({str(value) for value in frame["report_type"].dropna()})
    result["rows_sha256"] = hashlib.sha256(
        frame.sort_values(["pub_date", "source_id"]).to_csv(index=False).encode("utf-8")
    ).hexdigest()
    if len(result["publication_dates"]) < 2:
        result["errors"].append("revision example did not preserve multiple publication dates")
    result["passed"] = not result["errors"]
    return result


def load_joinquant() -> tuple[Any, Any]:
    try:
        import jqdata as jq  # type: ignore
        from jqdata import finance  # type: ignore
    except ImportError:
        import jqdatasdk as jq  # type: ignore
        from jqdatasdk import finance  # type: ignore
    return jq, finance


def main() -> None:
    jq, finance = load_joinquant()
    audits = []
    for index_id in INDEX_IDS:
        for query_date in PROBE_DATES:
            try:
                weights = jq.get_index_weights(index_id, date=query_date)
                stocks = jq.get_index_stocks(index_id, date=query_date)
                audits.append(audit_weight_frame(index_id, query_date, weights, stocks))
            except Exception as error:
                audits.append({
                    "index_id": index_id,
                    "query_date": query_date,
                    "passed": False,
                    "errors": [f"{type(error).__name__}: {error}"],
                })
    try:
        revision = audit_financial_revision_identity(jq, finance)
    except Exception as error:
        revision = {
            "passed": False,
            "errors": [f"{type(error).__name__}: {error}"],
        }
    result = {
        "schema_version": "1.0",
        "generated_at": datetime.now().astimezone().isoformat(),
        "purpose": "verify documented JoinQuant point-in-time behavior before any value backtest",
        "index_audits": audits,
        "financial_revision_audit": revision,
        "all_index_probes_passed": all(item["passed"] for item in audits),
        "financial_revision_probe_passed": revision["passed"],
        "historical_value_backtest_authorized": False,
        "authorization_note": "this probe verifies fields and dates only; the 80% historical coverage gate remains separate",
    }
    print("QUANTPILOT_POINT_IN_TIME_AUDIT=" + json.dumps(result, ensure_ascii=False, default=str))


if __name__ == "__main__":
    main()
