from __future__ import annotations

import hashlib
import json
from datetime import datetime
from pathlib import Path

import requests


ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "data" / "normalized" / "current_official_chinext_snapshot.json"
MANIFEST = ROOT / "data" / "manifests" / "current_official_chinext_snapshot.json"
BASE = "https://www.cnindex.com.cn"


def canonical_json(value: object) -> bytes:
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n").encode("utf-8")


def get(session: requests.Session, path: str, params: dict[str, object]) -> tuple[dict, str]:
    response = session.get(BASE + path, params=params, timeout=60)
    response.raise_for_status()
    return response.json(), response.url


def download() -> dict[str, object]:
    session = requests.Session()
    session.headers.update({"User-Agent": "QuantPilot-Official-Index-Audit/1.0", "Referer": BASE + "/"})
    identity, identity_url = get(session, "/index/selectIndexByCode", {"codeValue": "399006"})
    intro, intro_url = get(session, "/index-intro", {"indexcode": "399006"})
    sample, sample_url = get(session, "/sample-detail/detail", {
        "indexcode": "399006",
        "dateStr": "2026-06",
        "pageNum": 1,
        "rows": 100,
    })
    rows = sample["data"]["rows"]
    if sample["data"]["total"] != 100 or len(rows) != 100:
        raise RuntimeError("399006 current official endpoint did not return 100 constituents")
    snapshot_dates = {item["dateStr"] for item in rows}
    if len(snapshot_dates) != 1:
        raise RuntimeError("399006 official rows have inconsistent snapshot dates")
    normalized_rows = [{
        "constituent_code": item["seccode"],
        "constituent_name": item["secname"],
        "industry": item["trade"],
        "weight": None if item["weight"] == "--" else float(item["weight"]) / 100,
    } for item in rows]
    numeric = [item["weight"] for item in normalized_rows if item["weight"] is not None]
    payload: dict[str, object] = {
        "schema_version": "1.0",
        "provider": "深圳证券信息有限公司（国证指数网）",
        "retrieved_at": datetime.now().astimezone().isoformat(),
        "index_code": identity["data"]["indexcode"],
        "index_name": identity["data"]["indexfullcname"],
        "snapshot_date": next(iter(snapshot_dates)),
        "requested_date": "2026-06",
        "requested_date_honored": next(iter(snapshot_dates)).startswith("2026-06"),
        "constituent_count": len(normalized_rows),
        "numeric_weight_count": len(numeric),
        "numeric_weight_sum": sum(numeric),
        "selection_rule": intro["data"]["xygz"],
        "weight_method": intro["data"]["jsfs"],
        "single_constituent_cap": intro["data"]["qzsx"],
        "rebalance_frequency_per_year": intro["data"]["typl"],
        "identity_source_url": identity_url,
        "intro_source_url": intro_url,
        "sample_source_url": sample_url,
        "historical_signal_eligible": False,
        "reason": "the endpoint returned the current 2026-07-17 snapshot despite a 2026-06 request and supplied numeric weights for only 10 of 100 rows",
        "rows": normalized_rows,
    }
    content = canonical_json(payload)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_bytes(content)
    actual_hash = hashlib.sha256(OUTPUT.read_bytes()).hexdigest()
    manifest = {
        "output": str(OUTPUT.relative_to(ROOT)).replace("\\", "/"),
        "sha256": actual_hash,
        "constituent_count": len(normalized_rows),
        "numeric_weight_count": len(numeric),
        "historical_signal_eligible": False,
    }
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return manifest


if __name__ == "__main__":
    print(json.dumps(download(), ensure_ascii=False))
