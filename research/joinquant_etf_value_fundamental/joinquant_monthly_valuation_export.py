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
END = date(2026, 6, 30)
BATCH_SIZE = 200
OUTPUT_DIRECTORY = "quantpilot_joinquant_valuation_export"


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


def iter_months() -> list[tuple[int, int]]:
    result = []
    year, month = START.year, START.month
    while (year, month) <= (END.year, END.month):
        result.append((year, month))
        if month == 12:
            year, month = year + 1, 1
        else:
            month += 1
    return result


def batch_codes(codes: Iterable[str], size: int = BATCH_SIZE) -> list[list[str]]:
    rows = list(codes)
    if size <= 0:
        raise ValueError("batch size must be positive")
    return [rows[index:index + size] for index in range(0, len(rows), size)]


def last_trade_day(jq: Any, year: int, month: int) -> str:
    last_day = calendar.monthrange(year, month)[1]
    rows = list(jq.get_trade_days(
        start_date=f"{year:04d}-{month:02d}-01",
        end_date=f"{year:04d}-{month:02d}-{last_day:02d}",
    ))
    if not rows:
        raise RuntimeError(f"no trading day for {year:04d}-{month:02d}")
    return iso_date(rows[-1])


def normalize_valuation_frame(query_date: str, frame: Any) -> list[dict[str, object]]:
    required = {"code", "day", "market_cap", "pb_ratio"}
    missing = sorted(required - set(frame.columns))
    if missing:
        raise RuntimeError(f"valuation response missing columns: {missing}")
    if frame["code"].astype(str).duplicated().any():
        raise RuntimeError("duplicate valuation code for one query date")
    rows = []
    for _, row in frame.sort_values("code").iterrows():
        returned_date = iso_date(row["day"])
        if not returned_date:
            raise RuntimeError("valuation row has invalid day")
        if returned_date > query_date:
            raise RuntimeError(f"future valuation row: query={query_date}, returned={returned_date}")
        market_cap_100m = None if row["market_cap"] != row["market_cap"] else float(row["market_cap"])
        rows.append({
            "query_date": query_date,
            "returned_date": returned_date,
            "code": str(row["code"]),
            "market_cap_100m_cny": market_cap_100m,
            "market_cap_cny": None if market_cap_100m is None else market_cap_100m * 100_000_000,
            "circulating_market_cap_100m_cny": (
                None if "circulating_market_cap" not in frame.columns or row["circulating_market_cap"] != row["circulating_market_cap"]
                else float(row["circulating_market_cap"])
            ),
            "pb_ratio": None if row["pb_ratio"] != row["pb_ratio"] else float(row["pb_ratio"]),
            "pe_ratio": (
                None if "pe_ratio" not in frame.columns or row["pe_ratio"] != row["pe_ratio"]
                else float(row["pe_ratio"])
            ),
            "capitalization_10k_shares": (
                None if "capitalization" not in frame.columns or row["capitalization"] != row["capitalization"]
                else float(row["capitalization"])
            ),
        })
    return rows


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


def query_month(jq: Any, query_date: str) -> dict[str, object]:
    universe = sorted({
        str(code)
        for index_id in INDEX_IDS
        for code in jq.get_index_stocks(index_id, date=query_date)
    })
    valuation = jq.valuation
    fields = [
        valuation.code,
        valuation.day,
        valuation.market_cap,
        valuation.circulating_market_cap,
        valuation.pb_ratio,
        valuation.pe_ratio,
        valuation.capitalization,
    ]
    rows = []
    for codes in batch_codes(universe):
        query_object = jq.query(*fields).filter(valuation.code.in_(codes))
        frame = jq.get_fundamentals(query_object, date=query_date)
        rows.extend(normalize_valuation_frame(query_date, frame))
    returned_codes = {str(row["code"]) for row in rows}
    return {
        "query_date": query_date,
        "universe_count": len(universe),
        "row_count": len(rows),
        "code_coverage": round(len(returned_codes & set(universe)) / len(universe), 8) if universe else 0.0,
        "missing_codes": sorted(set(universe) - returned_codes),
        "rows": rows,
    }


def main() -> None:
    jq = load_joinquant()
    month_dates = {
        (year, month): last_trade_day(jq, year, month)
        for year, month in iter_months()
    }
    files = []
    failures = []
    for year in range(START.year, END.year + 1):
        snapshots = []
        for month in range(1, 13):
            if (year, month) not in month_dates:
                continue
            query_date = month_dates[(year, month)]
            try:
                snapshots.append(query_month(jq, query_date))
            except Exception as error:
                failures.append({
                    "query_date": query_date,
                    "error": f"{type(error).__name__}: {error}",
                })
        path = f"{OUTPUT_DIRECTORY}/monthly_valuation_{year}.json"
        payload = {
            "schema_version": "1.0",
            "provider": "JoinQuant/JQData valuation",
            "year": year,
            "snapshots": snapshots,
            "credentials_saved": False,
        }
        files.append({
            "path": path,
            "sha256": write_output(jq, path, payload),
            "snapshot_count": len(snapshots),
            "row_count": sum(item["row_count"] for item in snapshots),
        })
        print(f"exported {path}: {len(snapshots)} snapshots")
    manifest = {
        "schema_version": "1.0",
        "generated_at": datetime.now().astimezone().isoformat(),
        "provider": "JoinQuant/JQData valuation",
        "start": START.isoformat(),
        "end": END.isoformat(),
        "files": files,
        "failures": failures,
        "credentials_saved": False,
        "historical_value_backtest_authorized": False,
        "authorization_note": "local importer must join valuations to point-in-time statements and historical weights",
    }
    write_output(jq, f"{OUTPUT_DIRECTORY}/manifest.json", manifest)
    print("QUANTPILOT_VALUATION_EXPORT_MANIFEST=" + json.dumps(manifest, ensure_ascii=False, default=str))


if __name__ == "__main__":
    main()
