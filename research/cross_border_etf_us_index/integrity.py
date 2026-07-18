from __future__ import annotations

import hashlib
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parent
REPOSITORY = ROOT.parents[1]


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def verify() -> dict[str, object]:
    lock_path = ROOT / "RESEARCH_LOCK.json"
    expected_lock = (ROOT / "RESEARCH_LOCK.sha256").read_text(
        encoding="utf-8"
    ).split()[0]
    actual_lock = sha256(lock_path)
    errors: list[str] = []
    if actual_lock != expected_lock:
        errors.append("research lock hash mismatch")
    lock = json.loads(lock_path.read_text(encoding="utf-8"))
    for item in lock["files"]:
        path = REPOSITORY / item["path"]
        if not path.exists():
            errors.append(f"missing locked file: {item['path']}")
        elif sha256(path) != item["sha256"]:
            errors.append(f"locked file changed: {item['path']}")
    return {
        "passed": not errors,
        "lock_sha256": actual_lock,
        "locked_files_checked": len(lock["files"]),
        "historical_returns_viewed_before_lock": lock[
            "historical_returns_viewed_before_lock"
        ],
        "errors": errors,
    }


if __name__ == "__main__":
    result = verify()
    print(json.dumps(result, ensure_ascii=False, indent=2))
    raise SystemExit(0 if result["passed"] else 1)

