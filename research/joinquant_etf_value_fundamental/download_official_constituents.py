from __future__ import annotations

import hashlib
import json
from datetime import datetime
from pathlib import Path

import requests


ROOT = Path(__file__).resolve().parent
RAW_DIR = ROOT / "data" / "raw" / "current_constituents"
MANIFEST_DIR = ROOT / "data" / "manifests"
SOURCES = {
    "000300": {
        "constituents": "https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/cons/000300cons.xls",
        "weights": "https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/closeweight/000300closeweight.xls",
    },
    "000905": {
        "constituents": "https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/cons/000905cons.xls",
        "weights": "https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/closeweight/000905closeweight.xls",
    },
    "000015": {
        "constituents": "https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/cons/000015cons.xls",
        "weights": "https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/closeweight/000015closeweight.xls",
    },
}


def download() -> dict[str, object]:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    MANIFEST_DIR.mkdir(parents=True, exist_ok=True)
    items = []
    for index_code, datasets in SOURCES.items():
        for dataset, url in datasets.items():
            response = requests.get(
                url,
                timeout=30,
                headers={"User-Agent": "QuantPilot-Official-Source-Audit/1.0"},
            )
            response.raise_for_status()
            content = response.content
            if len(content) < 1_000:
                raise RuntimeError(f"{index_code}/{dataset}: official file is unexpectedly small")
            suffix = "cons" if dataset == "constituents" else "closeweight"
            path = RAW_DIR / f"{index_code}{suffix}.xls"
            path.write_bytes(content)
            items.append({
                "index_code": index_code,
                "dataset": dataset,
                "source_url": url,
                "retrieved_at": datetime.now().astimezone().isoformat(),
                "content_type": response.headers.get("Content-Type"),
                "bytes": len(content),
                "sha256": hashlib.sha256(content).hexdigest(),
                "local_path": str(path.relative_to(ROOT)).replace("\\", "/"),
                "historical_signal_eligible": False,
                "reason": "current official file is a date-stamped snapshot, not a registered historical effective-date series",
            })
    payload = {
        "schema_version": "1.0",
        "provider": "中证指数有限公司",
        "dataset": "current constituent files",
        "items": items,
    }
    (MANIFEST_DIR / "current_official_constituents.json").write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return payload


if __name__ == "__main__":
    result = download()
    print(json.dumps({"downloaded": len(result["items"])}, ensure_ascii=False))
