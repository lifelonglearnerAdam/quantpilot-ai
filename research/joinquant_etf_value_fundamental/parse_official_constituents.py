from __future__ import annotations

import hashlib
import json
from pathlib import Path

import pandas as pd


ROOT = Path(__file__).resolve().parent
RAW_DIR = ROOT / "data" / "raw" / "current_constituents"
NORMALIZED_DIR = ROOT / "data" / "normalized"
MANIFEST_PATH = ROOT / "data" / "manifests" / "current_official_constituents.json"


def normalize_code(value: object, exchange: str) -> str:
    code = str(value).split(".")[0].zfill(6)
    suffix = "XSHG" if "上海" in exchange else "XSHE" if "深圳" in exchange else "UNKNOWN"
    return f"{code}.{suffix}"


def parse() -> dict[str, object]:
    download_manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    source_hashes = {Path(item["local_path"]).name: item["sha256"] for item in download_manifest["items"]}
    result: dict[str, object] = {
        "schema_version": "1.0",
        "provider": "中证指数有限公司",
        "historical_signal_eligible": False,
        "reason": "only a current constituent snapshot and 2026-06-30 close weights are registered",
        "indices": {},
    }
    for index_code in ("000300", "000905", "000015"):
        constituent_path = RAW_DIR / f"{index_code}cons.xls"
        weight_path = RAW_DIR / f"{index_code}closeweight.xls"
        constituents = pd.read_excel(constituent_path, engine="xlrd")
        weights = pd.read_excel(weight_path, engine="xlrd")
        if constituents.shape[1] != 9 or weights.shape[1] != 10:
            raise RuntimeError(f"{index_code}: unexpected official workbook shape")
        constituent_codes = {
            normalize_code(row.iloc[4], str(row.iloc[7])) for _, row in constituents.iterrows()
        }
        rows = []
        for _, row in weights.iterrows():
            code = normalize_code(row.iloc[4], str(row.iloc[7]))
            rows.append({
                "effective_date": str(int(row.iloc[0])),
                "index_code": str(row.iloc[1]).zfill(6),
                "index_name": str(row.iloc[2]),
                "constituent_code": code,
                "constituent_name": str(row.iloc[5]),
                "exchange": "XSHG" if code.endswith("XSHG") else "XSHE",
                "weight": round(float(row.iloc[9]) / 100, 8),
            })
        weight_codes = {row["constituent_code"] for row in rows}
        total_weight = sum(row["weight"] for row in rows)
        if not 0.995 <= total_weight <= 1.005:
            raise RuntimeError(f"{index_code}: official weights sum to {total_weight:.6f}")
        result["indices"][index_code] = {
            "constituent_snapshot_date": str(int(constituents.iloc[0, 0])),
            "weight_effective_date": rows[0]["effective_date"],
            "constituent_count": len(constituents),
            "weight_count": len(rows),
            "weight_sum": round(total_weight, 8),
            "constituent_weight_set_match": constituent_codes == weight_codes,
            "only_in_current_constituents": sorted(constituent_codes - weight_codes),
            "only_in_weight_snapshot": sorted(weight_codes - constituent_codes),
            "source_files": {
                constituent_path.name: source_hashes[constituent_path.name],
                weight_path.name: source_hashes[weight_path.name],
            },
            "top_ten": sorted(rows, key=lambda item: item["weight"], reverse=True)[:10],
            "rows": rows,
        }
    NORMALIZED_DIR.mkdir(parents=True, exist_ok=True)
    output = NORMALIZED_DIR / "current_official_index_weights.json"
    content = json.dumps(result, ensure_ascii=False, indent=2) + "\n"
    output.write_text(content, encoding="utf-8")
    digest = hashlib.sha256(content.encode("utf-8")).hexdigest()
    summary = {
        "output": str(output.relative_to(ROOT)).replace("\\", "/"),
        "sha256": digest,
        "indices": {
            code: {
                key: value for key, value in item.items()
                if key in {"constituent_snapshot_date", "weight_effective_date", "constituent_count", "weight_count", "weight_sum", "constituent_weight_set_match"}
            }
            for code, item in result["indices"].items()
        },
    }
    (ROOT / "data" / "manifests" / "normalized_current_index_weights.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return summary


if __name__ == "__main__":
    print(json.dumps(parse(), ensure_ascii=False))
