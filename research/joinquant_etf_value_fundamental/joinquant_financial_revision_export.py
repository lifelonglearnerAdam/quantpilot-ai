from __future__ import annotations

import builtins
import calendar
import hashlib
import json
from datetime import date, datetime
from pathlib import Path
from typing import Any, Iterable


INDEX_IDS = ("000300.XSHG", "000905.XSHG", "000015.XSHG", "399006.XSHE")
START = date(2015, 1, 1)
END = date(2026, 7, 17)
MIN_REPORT_END = "2012-12-31"
BATCH_SIZE = 10
QUERY_LIMIT = 5000
OUTPUT_DIRECTORY = "quantpilot_joinquant_financial_export"
IDENTITY_FIELDS = (
    "company_name",
    "code",
    "pub_date",
    "source_id",
    "start_date",
    "end_date",
    "report_date",
    "report_type",
)
TABLE_FIELDS = {
    "STK_INCOME_STATEMENT": IDENTITY_FIELDS + (
        "total_operating_revenue",
        "operating_revenue",
        "operating_profit",
        "net_profit",
        "np_parent_company_owners",
        "financial_expense",
    ),
    "STK_CASHFLOW_STATEMENT": IDENTITY_FIELDS + (
        "net_operate_cash_flow",
        "net_invest_cash_flow",
        "net_finance_cash_flow",
        "cash_equivalent_increase",
    ),
    "STK_BALANCE_SHEET": IDENTITY_FIELDS + (
        "total_assets",
        "total_liability",
        "total_owner_equities",
        "total_owner_equities_attributable_to_parent_company",
        "accounts_receivable",
        "inventories",
        "goodwill",
        "shortterm_loan",
        "longterm_loan",
        "bonds_payable",
    ),
}


def load_joinquant() -> tuple[Any, Any]:
    try:
        import jqdata as jq  # type: ignore
        from jqdata import finance  # type: ignore
    except ImportError:
        import jqdatasdk as jq  # type: ignore
        from jqdatasdk import finance  # type: ignore
    return jq, finance


def iso_date(value: Any) -> str:
    if hasattr(value, "date") and not isinstance(value, date):
        value = value.date()
    return value.isoformat() if hasattr(value, "isoformat") else str(value)[:10]


def month_end_trade_days(jq: Any) -> list[str]:
    result = []
    year, month = START.year, START.month
    while (year, month) <= (END.year, END.month):
        month_end = calendar.monthrange(year, month)[1]
        days = list(jq.get_trade_days(
            start_date=f"{year:04d}-{month:02d}-01",
            end_date=f"{year:04d}-{month:02d}-{month_end:02d}",
        ))
        if not days:
            raise RuntimeError(f"no trade day returned for {year:04d}-{month:02d}")
        result.append(iso_date(days[-1]))
        if month == 12:
            year, month = year + 1, 1
        else:
            month += 1
    return result


def historical_constituent_universe(jq: Any) -> list[str]:
    result = set()
    for query_date in month_end_trade_days(jq):
        for index_id in INDEX_IDS:
            result.update(map(str, jq.get_index_stocks(index_id, date=query_date)))
    return sorted(result)


def batch_codes(codes: Iterable[str], size: int = BATCH_SIZE) -> list[list[str]]:
    rows = list(codes)
    if size <= 0:
        raise ValueError("batch size must be positive")
    return [rows[index:index + size] for index in range(0, len(rows), size)]


def available_field_names(table: Any, candidates: tuple[str, ...]) -> list[str]:
    return [name for name in candidates if hasattr(table, name)]


def write_output(jq: Any, path: str, payload: object) -> str:
    content = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"), default=str) + "\n"
    writer = getattr(builtins, "write_file", None) or getattr(jq, "write_file", None)
    if callable(writer):
        writer(path, content, append=False)
    else:
        local_path = Path(path)
        local_path.parent.mkdir(parents=True, exist_ok=True)
        local_path.write_text(content, encoding="utf-8")
    return hashlib.sha256(content.encode("utf-8")).hexdigest()


def export_table_batch(
    jq: Any,
    finance: Any,
    table_name: str,
    codes: list[str],
    batch_number: int,
) -> dict[str, object]:
    table = getattr(finance, table_name)
    field_names = available_field_names(table, TABLE_FIELDS[table_name])
    missing_identity = sorted({"code", "pub_date", "source_id", "end_date", "report_type"} - set(field_names))
    if missing_identity:
        raise RuntimeError(f"{table_name} missing revision identity fields: {missing_identity}")
    fields = [getattr(table, name) for name in field_names]
    query_object = jq.query(*fields).filter(
        table.code.in_(codes),
        table.pub_date <= END.isoformat(),
        table.end_date >= MIN_REPORT_END,
    ).limit(QUERY_LIMIT)
    frame = finance.run_query(query_object)
    if len(frame) >= QUERY_LIMIT:
        raise RuntimeError(f"{table_name} batch {batch_number} reached the {QUERY_LIMIT}-row limit")
    sort_fields = [name for name in ("code", "end_date", "pub_date", "source_id", "report_type") if name in frame.columns]
    if sort_fields:
        frame = frame.sort_values(sort_fields)
    rows = frame.to_dict(orient="records")
    path = f"{OUTPUT_DIRECTORY}/financial_{table_name.lower()}_{batch_number:04d}.json"
    payload = {
        "schema_version": "1.0",
        "provider": "JoinQuant/JQData finance report-period table",
        "table": table_name,
        "batch_number": batch_number,
        "requested_codes": codes,
        "fields": field_names,
        "rows": rows,
        "credentials_saved": False,
    }
    return {
        "path": path,
        "sha256": write_output(jq, path, payload),
        "table": table_name,
        "batch_number": batch_number,
        "requested_code_count": len(codes),
        "row_count": len(rows),
        "fields": field_names,
    }


def main() -> None:
    jq, finance = load_joinquant()
    universe = historical_constituent_universe(jq)
    universe_hash = hashlib.sha256("\n".join(universe).encode("utf-8")).hexdigest()
    files = []
    failures = []
    batches = batch_codes(universe)
    for table_name in TABLE_FIELDS:
        for batch_number, codes in enumerate(batches, start=1):
            try:
                record = export_table_batch(jq, finance, table_name, codes, batch_number)
                files.append(record)
                print(f"exported {record['path']}: {record['row_count']} rows")
            except Exception as error:
                failures.append({
                    "table": table_name,
                    "batch_number": batch_number,
                    "requested_codes": codes,
                    "error": f"{type(error).__name__}: {error}",
                })
    manifest = {
        "schema_version": "1.0",
        "generated_at": datetime.now().astimezone().isoformat(),
        "provider": "JoinQuant/JQData",
        "report_publication_cutoff": END.isoformat(),
        "minimum_report_end": MIN_REPORT_END,
        "universe_count": len(universe),
        "universe_sha256": universe_hash,
        "files": files,
        "failures": failures,
        "query_limit": QUERY_LIMIT,
        "batch_size": BATCH_SIZE,
        "credentials_saved": False,
        "point_in_time_financial_gate_passed": False,
        "gate_note": "local importer must verify version identity, announcement dates, statement scope, units and 80% constituent-weight coverage",
    }
    write_output(jq, f"{OUTPUT_DIRECTORY}/manifest.json", manifest)
    print("QUANTPILOT_FINANCIAL_EXPORT_MANIFEST=" + json.dumps(manifest, ensure_ascii=False, default=str))


if __name__ == "__main__":
    main()
