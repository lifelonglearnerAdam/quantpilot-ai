from __future__ import annotations

import hashlib
import json
import math
from datetime import date, datetime
from pathlib import Path


ROOT = Path(__file__).resolve().parent
INPUT_DIR = ROOT / "data" / "manual_joinquant_export"
PRIVATE_OUTPUT = ROOT / "data" / "private_joinquant" / "monthly_valuations.json"
MANIFEST = ROOT / "data" / "manifests" / "joinquant_valuation_import.json"
START = date(2015, 1, 1)
END = date(2026, 6, 30)
REQUIRED_COVERAGE = 0.80


def expected_months() -> list[str]:
    result = []
    year, month = START.year, START.month
    while (year, month) <= (END.year, END.month):
        result.append(f"{year:04d}-{month:02d}")
        if month == 12:
            year, month = year + 1, 1
        else:
            month += 1
    return result


def finite_or_none(value: object) -> float | None:
    if value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def validate_snapshot(snapshot: dict[str, object]) -> list[str]:
    errors: list[str] = []
    query_date = str(snapshot.get("query_date") or "")[:10]
    rows = list(snapshot.get("rows") or [])
    if not query_date or not rows:
        return ["snapshot is missing query_date or rows"]
    try:
        parsed_query = date.fromisoformat(query_date)
    except ValueError:
        return ["snapshot has invalid query_date"]
    if parsed_query > END:
        errors.append("query date is after the locked historical cutoff")
    codes: list[str] = []
    for number, row in enumerate(rows, start=1):
        if not isinstance(row, dict):
            errors.append(f"row {number} is not an object")
            continue
        code = str(row.get("code") or "")
        returned_date = str(row.get("returned_date") or "")[:10]
        if not code:
            errors.append(f"row {number} is missing code")
        codes.append(code)
        try:
            parsed_returned = date.fromisoformat(returned_date)
        except ValueError:
            errors.append(f"row {number} has invalid returned_date")
            continue
        if parsed_returned > parsed_query:
            errors.append(f"row {number} is a future valuation")
        market_cap_100m = finite_or_none(row.get("market_cap_100m_cny"))
        market_cap_cny = finite_or_none(row.get("market_cap_cny"))
        if market_cap_100m is None or market_cap_cny is None or market_cap_cny <= 0:
            errors.append(f"row {number} has missing or non-positive market cap")
        elif not math.isclose(market_cap_cny, market_cap_100m * 100_000_000, rel_tol=1e-9, abs_tol=1.0):
            errors.append(f"row {number} market-cap unit conversion mismatch")
        for field in ("pb_ratio", "pe_ratio", "capitalization_10k_shares"):
            value = row.get(field)
            if value is not None and finite_or_none(value) is None:
                errors.append(f"row {number} has non-finite {field}")
    if len(codes) != len(set(codes)):
        errors.append("duplicate valuation code in one snapshot")
    universe_count = int(snapshot.get("universe_count") or 0)
    row_count = int(snapshot.get("row_count") or 0)
    if row_count != len(rows):
        errors.append("declared row_count does not match rows")
    if universe_count <= 0 or len(set(codes) - {""}) / universe_count < REQUIRED_COVERAGE:
        errors.append("valuation code coverage is below 80%")
    if universe_count > 0 and len(set(codes) - {""}) > universe_count:
        errors.append("valuation code count exceeds declared historical universe")
    return errors


def run(
    input_dir: Path = INPUT_DIR,
    output_manifest: Path = MANIFEST,
    private_output: Path = PRIVATE_OUTPUT,
) -> dict[str, object]:
    files = []
    snapshots: list[dict[str, object]] = []
    errors: list[dict[str, object]] = []
    seen_months: set[str] = set()
    paths = sorted(input_dir.glob("monthly_valuation_*.json")) if input_dir.exists() else []
    for path in paths:
        content = path.read_bytes()
        try:
            payload = json.loads(content.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as error:
            errors.append({"file": path.name, "error": f"invalid JSON: {error}"})
            continue
        file_snapshots = list(payload.get("snapshots") or [])
        files.append({
            "file": path.name,
            "sha256": hashlib.sha256(content).hexdigest(),
            "snapshot_count": len(file_snapshots),
        })
        for snapshot in file_snapshots:
            if not isinstance(snapshot, dict):
                errors.append({"file": path.name, "error": "snapshot is not an object"})
                continue
            query_date = str(snapshot.get("query_date") or "")[:10]
            month = query_date[:7]
            snapshot_errors = validate_snapshot(snapshot)
            if month in seen_months:
                snapshot_errors.append("duplicate valuation month")
            seen_months.add(month)
            if snapshot_errors:
                errors.append({"file": path.name, "query_date": query_date, "errors": snapshot_errors})
            else:
                snapshots.append(snapshot)

    expected = set(expected_months())
    valid = {str(item["query_date"])[:7] for item in snapshots}
    coverage = len(expected & valid) / len(expected)
    passed = bool(files) and not errors and coverage >= REQUIRED_COVERAGE
    result: dict[str, object] = {
        "schema_version": "1.0",
        "generated_at": datetime.now().astimezone().isoformat(),
        "input_directory": (
            str(input_dir.relative_to(ROOT)).replace("\\", "/")
            if input_dir.is_relative_to(ROOT)
            else str(input_dir)
        ),
        "files": files,
        "file_count": len(files),
        "valid_snapshot_count": len(snapshots),
        "expected_snapshot_count": len(expected),
        "coverage": round(coverage, 8),
        "required_coverage": REQUIRED_COVERAGE,
        "missing_months": sorted(expected - valid),
        "errors": errors,
        "valuation_import_passed": passed,
        "historical_value_backtest_authorized": False,
        "decision": (
            "valuation import passed; still requires index and point-in-time financial gates"
            if passed
            else "valuation evidence failed closed"
        ),
    }
    if snapshots:
        private_output.parent.mkdir(parents=True, exist_ok=True)
        private_output.write_text(
            json.dumps({"snapshots": snapshots}, ensure_ascii=False, separators=(",", ":")) + "\n",
            encoding="utf-8",
        )
        result["private_output"] = (
            str(private_output.relative_to(ROOT)).replace("\\", "/")
            if private_output.is_relative_to(ROOT)
            else str(private_output)
        )
        result["private_output_sha256"] = hashlib.sha256(private_output.read_bytes()).hexdigest()
    output_manifest.parent.mkdir(parents=True, exist_ok=True)
    output_manifest.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return result


if __name__ == "__main__":
    payload = run()
    print(json.dumps({
        "file_count": payload["file_count"],
        "coverage": payload["coverage"],
        "valuation_import_passed": payload["valuation_import_passed"],
        "historical_value_backtest_authorized": payload["historical_value_backtest_authorized"],
    }, ensure_ascii=False))
