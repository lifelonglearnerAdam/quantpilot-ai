from __future__ import annotations

import hashlib
import json
from collections import Counter, defaultdict
from datetime import date, datetime
from pathlib import Path
from typing import Iterable


ROOT = Path(__file__).resolve().parent
INPUT_DIR = ROOT / "data" / "manual_joinquant_export"
PRIVATE_OUTPUT = ROOT / "data" / "private_joinquant" / "versioned_financial_statements.json"
MANIFEST = ROOT / "data" / "manifests" / "joinquant_financial_import.json"
PUBLICATION_CUTOFF = date(2026, 7, 17)
REQUIRED_TABLES = {
    "STK_INCOME_STATEMENT",
    "STK_CASHFLOW_STATEMENT",
    "STK_BALANCE_SHEET",
}
REQUIRED_IDENTITY_FIELDS = {
    "code",
    "pub_date",
    "source_id",
    "end_date",
    "report_type",
}


def iso_date(value: object) -> str:
    text = str(value or "")[:10]
    try:
        return date.fromisoformat(text).isoformat()
    except ValueError:
        return ""


def row_identity(table: str, row: dict[str, object]) -> tuple[str, ...]:
    return (
        table,
        str(row.get("code") or ""),
        iso_date(row.get("end_date")),
        iso_date(row.get("pub_date")),
        str(row.get("source_id") or ""),
        str(row.get("report_type") or ""),
    )


def validate_rows(
    table: str,
    fields: Iterable[str],
    rows: list[dict[str, object]],
) -> list[dict[str, object]]:
    errors: list[dict[str, object]] = []
    missing_fields = sorted(REQUIRED_IDENTITY_FIELDS - set(fields))
    if missing_fields:
        errors.append({"table": table, "error": f"missing identity fields: {missing_fields}"})
        return errors
    seen = set()
    for number, row in enumerate(rows, start=1):
        identity = row_identity(table, row)
        missing_values = [
            name for name in REQUIRED_IDENTITY_FIELDS
            if row.get(name) in (None, "")
        ]
        if missing_values:
            errors.append({
                "table": table,
                "row": number,
                "error": f"missing identity values: {sorted(missing_values)}",
            })
            continue
        publication_date = iso_date(row.get("pub_date"))
        report_end = iso_date(row.get("end_date"))
        if not publication_date or not report_end:
            errors.append({"table": table, "row": number, "error": "invalid pub_date or end_date"})
        elif publication_date > PUBLICATION_CUTOFF.isoformat():
            errors.append({"table": table, "row": number, "error": "publication date is after locked cutoff"})
        if identity in seen:
            errors.append({"table": table, "row": number, "error": "duplicate revision identity"})
        seen.add(identity)
    return errors


def run(
    input_dir: Path = INPUT_DIR,
    output_manifest: Path = MANIFEST,
    private_output: Path = PRIVATE_OUTPUT,
) -> dict[str, object]:
    files = []
    all_rows: list[dict[str, object]] = []
    errors: list[dict[str, object]] = []
    table_counts: Counter[str] = Counter()
    table_codes: dict[str, set[str]] = defaultdict(set)
    version_groups: dict[tuple[str, str, str], set[tuple[str, str]]] = defaultdict(set)

    paths = sorted(input_dir.glob("financial_*.json")) if input_dir.exists() else []
    for path in paths:
        content = path.read_bytes()
        try:
            payload = json.loads(content.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as error:
            errors.append({"file": path.name, "error": f"invalid JSON: {error}"})
            continue
        table = str(payload.get("table") or "")
        fields = list(payload.get("fields") or [])
        rows = list(payload.get("rows") or [])
        if table not in REQUIRED_TABLES:
            errors.append({"file": path.name, "error": f"unexpected table: {table}"})
            continue
        if len(rows) >= 5000:
            errors.append({"file": path.name, "error": "file reached query limit and may be truncated"})
        row_errors = validate_rows(table, fields, rows)
        errors.extend({"file": path.name, **error} for error in row_errors)
        files.append({
            "file": path.name,
            "sha256": hashlib.sha256(content).hexdigest(),
            "table": table,
            "row_count": len(rows),
            "requested_code_count": len(payload.get("requested_codes") or []),
            "fields": fields,
        })
        for row in rows:
            record = {"table": table, **row}
            all_rows.append(record)
            table_counts[table] += 1
            code = str(row.get("code") or "")
            table_codes[table].add(code)
            key = (table, code, iso_date(row.get("end_date")))
            version_groups[key].add((iso_date(row.get("pub_date")), str(row.get("source_id") or "")))

    present_tables = set(table_counts)
    missing_tables = sorted(REQUIRED_TABLES - present_tables)
    if paths and missing_tables:
        errors.append({"error": f"missing required tables: {missing_tables}"})
    revision_group_count = sum(len(versions) > 1 for versions in version_groups.values())
    payload: dict[str, object] = {
        "schema_version": "1.0",
        "generated_at": datetime.now().astimezone().isoformat(),
        "input_directory": str(input_dir.relative_to(ROOT)).replace("\\", "/") if input_dir.is_relative_to(ROOT) else str(input_dir),
        "files": files,
        "file_count": len(files),
        "tables_present": sorted(present_tables),
        "missing_tables": missing_tables,
        "row_counts": dict(sorted(table_counts.items())),
        "unique_code_counts": {
            table: len(codes - {""}) for table, codes in sorted(table_codes.items())
        },
        "revision_group_count": revision_group_count,
        "errors": errors,
        "raw_version_import_passed": bool(files) and not errors and present_tables == REQUIRED_TABLES,
        "point_in_time_financial_gate_passed": False,
        "historical_value_backtest_authorized": False,
        "decision": "raw statement versions require point-in-time selection, unit normalization, industry handling and 80% weight coverage before signals",
    }
    if all_rows:
        private_output.parent.mkdir(parents=True, exist_ok=True)
        private_output.write_text(json.dumps({"rows": all_rows}, ensure_ascii=False, default=str) + "\n", encoding="utf-8")
        payload["private_output"] = str(private_output.relative_to(ROOT)).replace("\\", "/") if private_output.is_relative_to(ROOT) else str(private_output)
        payload["private_output_sha256"] = hashlib.sha256(private_output.read_bytes()).hexdigest()
    output_manifest.parent.mkdir(parents=True, exist_ok=True)
    output_manifest.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return payload


if __name__ == "__main__":
    result = run()
    print(json.dumps({
        "file_count": result["file_count"],
        "raw_version_import_passed": result["raw_version_import_passed"],
        "errors": len(result["errors"]),
        "historical_value_backtest_authorized": result["historical_value_backtest_authorized"],
    }, ensure_ascii=False))
