from __future__ import annotations

import hashlib
import json
from datetime import date, datetime
from pathlib import Path


ROOT = Path(__file__).resolve().parent
INPUT_DIR = ROOT / "data" / "manual_joinquant_export"
PRIVATE_OUTPUT = ROOT / "data" / "private_joinquant" / "historical_index_weights.json"
MANIFEST = ROOT / "data" / "manifests" / "joinquant_historical_index_import.json"
INDEX_IDS = ("000300.XSHG", "000905.XSHG", "000015.XSHG", "399006.XSHE")
START = date(2015, 1, 1)
END = date(2026, 6, 30)
REQUIRED_COVERAGE = 0.8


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


def validate_snapshot(snapshot: dict[str, object]) -> list[str]:
    errors = []
    query_date = str(snapshot.get("query_date") or "")
    rows = list(snapshot.get("rows") or [])
    if not query_date or not rows:
        return ["snapshot is missing query_date or rows"]
    codes = [str(row.get("code")) for row in rows]
    if len(codes) != len(set(codes)):
        errors.append("duplicate constituent code")
    returned_dates = {str(row.get("returned_date") or "") for row in rows}
    if "" in returned_dates:
        errors.append("row is missing returned_date")
    if any(returned > query_date for returned in returned_dates):
        errors.append("future nearest-date fallback")
    weight_sum = sum(float(row["weight"]) for row in rows)
    if not (0.995 <= weight_sum <= 1.005 or 99.5 <= weight_sum <= 100.5):
        errors.append(f"weight sum out of range: {weight_sum:.8f}")
    return errors


def run(
    input_dir: Path = INPUT_DIR,
    output_manifest: Path = MANIFEST,
    private_output: Path = PRIVATE_OUTPUT,
) -> dict[str, object]:
    files = []
    snapshots = []
    errors = []
    seen_keys = set()
    for path in sorted(input_dir.glob("index_weights_*.json")) if input_dir.exists() else []:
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
            key = (str(snapshot.get("index_id")), str(snapshot.get("query_date")))
            snapshot_errors = validate_snapshot(snapshot)
            if key in seen_keys:
                snapshot_errors.append("duplicate index/date snapshot")
            seen_keys.add(key)
            if snapshot_errors:
                errors.append({"index_id": key[0], "query_date": key[1], "errors": snapshot_errors})
            else:
                snapshots.append(snapshot)

    expected = {(index_id, month) for index_id in INDEX_IDS for month in expected_months()}
    valid = {(str(item["index_id"]), str(item["query_date"])[:7]) for item in snapshots}
    matched = expected & valid
    coverage = len(matched) / len(expected)
    payload: dict[str, object] = {
        "schema_version": "1.0",
        "generated_at": datetime.now().astimezone().isoformat(),
        "input_directory": str(input_dir.relative_to(ROOT)).replace("\\", "/") if input_dir.is_relative_to(ROOT) else str(input_dir),
        "files": files,
        "valid_snapshot_count": len(snapshots),
        "expected_snapshot_count": len(expected),
        "coverage": round(coverage, 8),
        "required_coverage": REQUIRED_COVERAGE,
        "errors": errors,
        "missing_sample": [
            {"index_id": index_id, "month": month}
            for index_id, month in sorted(expected - matched)[:100]
        ],
        "historical_index_weight_gate_passed": coverage >= REQUIRED_COVERAGE and not errors,
        "historical_value_backtest_authorized": False,
        "decision": "index weights alone never authorize value backtesting; point-in-time financial coverage must also pass",
    }
    if snapshots:
        private_output.parent.mkdir(parents=True, exist_ok=True)
        private_output.write_text(json.dumps({"snapshots": snapshots}, ensure_ascii=False) + "\n", encoding="utf-8")
        payload["private_output"] = str(private_output.relative_to(ROOT)).replace("\\", "/") if private_output.is_relative_to(ROOT) else str(private_output)
        payload["private_output_sha256"] = hashlib.sha256(private_output.read_bytes()).hexdigest()
    output_manifest.parent.mkdir(parents=True, exist_ok=True)
    output_manifest.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return payload


if __name__ == "__main__":
    result = run()
    print(json.dumps({
        "coverage": result["coverage"],
        "errors": len(result["errors"]),
        "historical_index_weight_gate_passed": result["historical_index_weight_gate_passed"],
    }, ensure_ascii=False))
