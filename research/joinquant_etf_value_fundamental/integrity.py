from __future__ import annotations

import hashlib
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parent
REPOSITORY = ROOT.parents[1]


def sha256_bytes(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def sha256_file(path: Path) -> str:
    return sha256_bytes(path.read_bytes())


def verify_research_lock() -> dict[str, object]:
    lock_path = ROOT / "RESEARCH_LOCK.json"
    expected_lock_hash = (ROOT / "RESEARCH_LOCK.sha256").read_text(encoding="utf-8").split()[0]
    actual_lock_hash = sha256_file(lock_path)
    errors: list[str] = []
    if actual_lock_hash != expected_lock_hash:
        errors.append("RESEARCH_LOCK.json hash mismatch")

    lock = json.loads(lock_path.read_text(encoding="utf-8"))
    for item in lock["files"]:
        path = REPOSITORY / item["path"]
        if not path.exists():
            errors.append(f"missing locked file: {item['path']}")
            continue
        if item["enforcement"] == "immutable":
            actual = sha256_file(path)
        else:
            base_length = int(item["base_byte_length"])
            content = path.read_bytes()
            if len(content) < base_length:
                errors.append(f"append-only file was truncated: {item['path']}")
                continue
            actual = sha256_bytes(content[:base_length])
        if actual != item["sha256"]:
            errors.append(f"locked content changed: {item['path']}")

    legacy = json.loads((ROOT / "LEGACY_RESEARCH_INTEGRITY.json").read_text(encoding="utf-8"))
    for item in legacy["files"]:
        path = REPOSITORY / item["path"]
        if not path.exists() or sha256_file(path) != item["sha256"]:
            errors.append(f"legacy research integrity failure: {item['path']}")

    return {
        "passed": not errors,
        "lock_sha256": actual_lock_hash,
        "legacy_files_checked": len(legacy["files"]),
        "locked_files_checked": len(lock["files"]),
        "errors": errors,
    }


if __name__ == "__main__":
    result = verify_research_lock()
    print(json.dumps(result, ensure_ascii=False, indent=2))
    raise SystemExit(0 if result["passed"] else 1)
