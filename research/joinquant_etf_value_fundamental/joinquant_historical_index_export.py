from __future__ import annotations

import builtins
import calendar
import hashlib
import json
from datetime import date, datetime
from pathlib import Path
from typing import Any


INDEX_IDS = ("000300.XSHG", "000905.XSHG", "000015.XSHG", "399006.XSHE")
START = date(2015, 1, 1)
END = date(2026, 6, 30)
OUTPUT_DIRECTORY = "quantpilot_joinquant_export"


def load_joinquant() -> Any:
    try:
        import jqdata as jq  # type: ignore
    except ImportError:
        import jqdatasdk as jq  # type: ignore
    return jq


def iso_date(value: Any) -> str:
    if hasattr(value, "date") and not isinstance(value, date):
        value = value.date()
    return value.isoformat() if hasattr(value, "isoformat") else str(value)[:10]


def iter_months(start: date = START, end: date = END) -> list[tuple[int, int]]:
    result = []
    year, month = start.year, start.month
    while (year, month) <= (end.year, end.month):
        result.append((year, month))
        if month == 12:
            year, month = year + 1, 1
        else:
            month += 1
    return result


def last_trade_day(jq: Any, year: int, month: int) -> str:
    start = f"{year:04d}-{month:02d}-01"
    end = f"{year:04d}-{month:02d}-{calendar.monthrange(year, month)[1]:02d}"
    days = list(jq.get_trade_days(start_date=start, end_date=end))
    if not days:
        raise RuntimeError(f"no trade day returned for {year:04d}-{month:02d}")
    return iso_date(days[-1])


def normalize_snapshot(index_id: str, query_date: str, weights: Any, stocks: list[str]) -> dict[str, object]:
    if weights is None or weights.empty:
        raise RuntimeError("no weight rows returned")
    required = {"date", "weight"}
    missing = sorted(required - set(weights.columns))
    if missing:
        raise RuntimeError(f"missing required weight columns: {missing}")
    frame = weights.copy()
    if "code" not in frame.columns:
        frame["code"] = frame.index.astype(str)
    frame["code"] = frame["code"].astype(str)
    returned_dates = sorted({iso_date(value) for value in frame["date"].dropna()})
    if not returned_dates:
        raise RuntimeError("weight rows do not expose their actual date")
    if any(returned > query_date for returned in returned_dates):
        raise RuntimeError(f"future nearest-date fallback: query={query_date}, returned={returned_dates}")
    if frame["code"].duplicated().any():
        raise RuntimeError("duplicate constituent code in one weight snapshot")
    weight_codes = set(frame["code"])
    stock_codes = set(map(str, stocks))
    intersection = weight_codes & stock_codes
    constituent_coverage = len(intersection) / len(weight_codes) if weight_codes else 0.0
    if constituent_coverage < 0.95:
        raise RuntimeError(f"historical constituent coverage is only {constituent_coverage:.2%}")
    rows = []
    for _, row in frame.sort_values("code").iterrows():
        rows.append({
            "index_id": index_id,
            "query_date": query_date,
            "returned_date": iso_date(row["date"]),
            "code": str(row["code"]),
            "display_name": None if "display_name" not in frame.columns else str(row["display_name"]),
            "weight": float(row["weight"]),
        })
    return {
        "index_id": index_id,
        "query_date": query_date,
        "returned_dates": returned_dates,
        "row_count": len(rows),
        "weight_sum": round(sum(row["weight"] for row in rows), 8),
        "constituent_coverage": round(constituent_coverage, 8),
        "rows": rows,
    }


def write_output(jq: Any, path: str, payload: object) -> str:
    content = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n"
    writer = getattr(builtins, "write_file", None) or getattr(jq, "write_file", None)
    if callable(writer):
        writer(path, content, append=False)
    else:
        local_path = Path(path)
        local_path.parent.mkdir(parents=True, exist_ok=True)
        local_path.write_text(content, encoding="utf-8")
    return hashlib.sha256(content.encode("utf-8")).hexdigest()


def main() -> None:
    jq = load_joinquant()
    month_dates = {(year, month): last_trade_day(jq, year, month) for year, month in iter_months()}
    files = []
    failures = []
    for index_id in INDEX_IDS:
        for year in range(START.year, END.year + 1):
            snapshots = []
            for month in range(1, 13):
                if (year, month) not in month_dates:
                    continue
                query_date = month_dates[(year, month)]
                try:
                    snapshot = normalize_snapshot(
                        index_id,
                        query_date,
                        jq.get_index_weights(index_id, date=query_date),
                        jq.get_index_stocks(index_id, date=query_date),
                    )
                    snapshots.append(snapshot)
                except Exception as error:
                    failures.append({
                        "index_id": index_id,
                        "query_date": query_date,
                        "error": f"{type(error).__name__}: {error}",
                    })
            path = f"{OUTPUT_DIRECTORY}/index_weights_{index_id.split('.')[0]}_{year}.json"
            payload = {
                "schema_version": "1.0",
                "provider": "JoinQuant/JQData",
                "index_id": index_id,
                "year": year,
                "snapshots": snapshots,
                "credentials_saved": False,
            }
            digest = write_output(jq, path, payload)
            files.append({
                "path": path,
                "sha256": digest,
                "snapshot_count": len(snapshots),
                "row_count": sum(item["row_count"] for item in snapshots),
            })
            print(f"exported {path}: {len(snapshots)} snapshots")
    manifest = {
        "schema_version": "1.0",
        "generated_at": datetime.now().astimezone().isoformat(),
        "provider": "JoinQuant/JQData",
        "start": START.isoformat(),
        "end": END.isoformat(),
        "index_ids": INDEX_IDS,
        "files": files,
        "failures": failures,
        "credentials_saved": False,
        "historical_value_backtest_authorized": False,
        "authorization_note": "local importer must independently reach the locked 80% coverage gate",
    }
    manifest_path = f"{OUTPUT_DIRECTORY}/manifest.json"
    write_output(jq, manifest_path, manifest)
    print("QUANTPILOT_EXPORT_MANIFEST=" + json.dumps(manifest, ensure_ascii=False, default=str))


if __name__ == "__main__":
    main()
