"""Frozen forward-observation status and append-only hash-chain log."""

from __future__ import annotations

import hashlib
import json
from datetime import datetime
from pathlib import Path
from typing import Any, Mapping


def canonical_json(value: object) -> bytes:
    return json.dumps(
        value, ensure_ascii=False, sort_keys=True, separators=(",", ":")
    ).encode("utf-8")


def file_sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def verify_append_only_log(path: Path) -> dict[str, object]:
    if not path.exists():
        return {"passed": True, "entries": 0, "last_hash": None, "errors": []}
    errors: list[str] = []
    previous_hash: str | None = None
    entries = 0
    for line_number, line in enumerate(
        path.read_text(encoding="utf-8").splitlines(), start=1
    ):
        if not line.strip():
            errors.append(f"line {line_number} is empty")
            continue
        try:
            record = json.loads(line)
        except json.JSONDecodeError as error:
            errors.append(f"line {line_number} invalid JSON: {error}")
            continue
        if record.get("sequence") != entries + 1:
            errors.append(f"line {line_number} sequence mismatch")
        if record.get("previous_hash") != previous_hash:
            errors.append(f"line {line_number} previous hash mismatch")
        claimed_hash = record.get("record_hash")
        unsigned = {key: value for key, value in record.items() if key != "record_hash"}
        actual_hash = hashlib.sha256(canonical_json(unsigned)).hexdigest()
        if claimed_hash != actual_hash:
            errors.append(f"line {line_number} record hash mismatch")
        previous_hash = str(claimed_hash or "")
        entries += 1
    return {
        "passed": not errors,
        "entries": entries,
        "last_hash": previous_hash,
        "errors": errors,
    }


def append_event(
    path: Path,
    event: Mapping[str, Any],
    *,
    forward_observation_authorized: bool,
    gate_sha256: str,
) -> dict[str, object]:
    """Append one immutable event after verifying the complete existing chain."""

    if not forward_observation_authorized:
        raise PermissionError("forward observation gate is closed")
    if len(gate_sha256) != 64:
        raise ValueError("invalid forward gate hash")
    verification = verify_append_only_log(path)
    if verification["passed"] is not True:
        raise RuntimeError("existing forward log hash chain is invalid")
    unsigned = {
        "sequence": int(verification["entries"]) + 1,
        "recorded_at": datetime.now().astimezone().isoformat(),
        "gate_sha256": gate_sha256,
        "previous_hash": verification["last_hash"],
        "event": dict(event),
    }
    record = {
        **unsigned,
        "record_hash": hashlib.sha256(canonical_json(unsigned)).hexdigest(),
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8", newline="\n") as handle:
        handle.write(json.dumps(record, ensure_ascii=False, sort_keys=True) + "\n")
    return record


def build_status(
    quality: Mapping[str, Any],
    walk: Mapping[str, Any],
    capital: Mapping[str, Any],
    anti_overfit: Mapping[str, Any],
    *,
    gate_sha256: str,
    gate_hash_verified: bool,
) -> dict[str, object]:
    prerequisites = {
        "research_lock_verified": quality.get("research_lock", {}).get("passed")
        is True,
        "historical_data_gate_passed": quality.get(
            "historical_value_backtest_authorized"
        )
        is True,
        "walk_forward_gate_passed": walk.get("forward_gate_passed") is True,
        "capital_10k_stress_generated": capital.get(
            "performance_metrics_generated"
        )
        is True,
        "anti_overfit_passed": anti_overfit.get("passed") is True,
        "forward_gate_hash_verified": gate_hash_verified,
    }
    authorized = all(prerequisites.values())
    return {
        "schema_version": "1.0",
        "status": (
            "ready_not_started" if authorized else "not_started_historical_gate_failed"
        ),
        "forward_gate_sha256": gate_sha256,
        "forward_gate_hash_verified": gate_hash_verified,
        "prerequisites": prerequisites,
        "log_policy": "append_only_sha256_chain",
        "log_started": False,
        "log_path": None,
        "log_entries": 0,
        "minimum_trading_days": 120,
        "minimum_monthly_decision_points": 6,
        "minimum_executable_allocation_changes": 2,
        "forward_observation_authorized": authorized,
        "simulation_account_created": False,
        "broker_connection_authorized": False,
        "real_money_allowed": False,
        "decision": (
            "historical gates passed; a separate human action may start paper observation"
            if authorized
            else "historical gates failed; no paper account or append-only observation log may be created"
        ),
    }

