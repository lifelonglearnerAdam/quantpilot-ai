from __future__ import annotations

import hashlib
import io
import json
import zipfile
from datetime import datetime
from pathlib import Path
from xml.etree import ElementTree

import requests


ROOT = Path(__file__).resolve().parent
RAW_DIR = ROOT / "data" / "raw" / "current_chinext_month_end"
OUTPUT = ROOT / "data" / "normalized" / "official_chinext_month_end_2026-06-30.json"
MANIFEST = ROOT / "data" / "manifests" / "official_chinext_month_end_2026-06-30.json"
SOURCE_URL = "https://www.cnindex.com.cn/sample-detail/download-history?indexcode=399006"
NS = {"x": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}


def canonical_json(value: object) -> bytes:
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n").encode("utf-8")


def column_number(reference: str) -> int:
    letters = "".join(character for character in reference if character.isalpha()).upper()
    result = 0
    for character in letters:
        result = result * 26 + ord(character) - ord("A") + 1
    return result - 1


def _shared_strings(archive: zipfile.ZipFile) -> list[str]:
    try:
        root = ElementTree.fromstring(archive.read("xl/sharedStrings.xml"))
    except KeyError:
        return []
    return ["".join(node.text or "" for node in item.findall(".//x:t", NS)) for item in root.findall("x:si", NS)]


def parse_xlsx(content: bytes) -> list[list[str]]:
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        strings = _shared_strings(archive)
        root = ElementTree.fromstring(archive.read("xl/worksheets/sheet1.xml"))
    result = []
    for row in root.findall(".//x:sheetData/x:row", NS):
        values: dict[int, str] = {}
        for cell in row.findall("x:c", NS):
            position = column_number(cell.attrib.get("r", "A1"))
            cell_type = cell.attrib.get("t")
            if cell_type == "inlineStr":
                value = "".join(node.text or "" for node in cell.findall(".//x:t", NS))
            else:
                value_node = cell.find("x:v", NS)
                value = "" if value_node is None else value_node.text or ""
                if cell_type == "s" and value:
                    value = strings[int(value)]
            values[position] = value.strip()
        if values:
            result.append([values.get(index, "") for index in range(max(values) + 1)])
    return result


def download() -> dict[str, object]:
    response = requests.get(
        SOURCE_URL,
        headers={
            "User-Agent": "QuantPilot-Official-Index-Audit/1.0",
            "Referer": "https://www.cnindex.com.cn/index-detail.html?indexCode=399006",
        },
        timeout=60,
    )
    response.raise_for_status()
    content = response.content
    if not content.startswith(b"PK\x03\x04"):
        raise RuntimeError("official 399006 month-end download is not an XLSX workbook")
    rows = parse_xlsx(content)
    expected_header = ["日期", "样本代码", "样本简称", "所属行业", "总市值(亿元)", "权重（%）"]
    if not rows or rows[0] != expected_header:
        raise RuntimeError(f"unexpected official workbook header: {rows[0] if rows else None}")
    normalized = []
    for row in rows[1:]:
        if len(row) < 6:
            raise RuntimeError(f"official workbook row has fewer than six cells: {row}")
        normalized.append({
            "effective_date": row[0],
            "constituent_code": row[1].zfill(6),
            "constituent_name": row[2],
            "industry": row[3],
            "total_market_cap_100m_cny": float(row[4]),
            "weight": float(row[5]) / 100,
        })
    dates = {row["effective_date"] for row in normalized}
    codes = {row["constituent_code"] for row in normalized}
    weight_sum = sum(row["weight"] for row in normalized)
    if dates != {"2026-06-30"}:
        raise RuntimeError(f"official month-end workbook contains unexpected dates: {sorted(dates)}")
    if len(normalized) != 100 or len(codes) != 100:
        raise RuntimeError("official month-end workbook does not contain 100 unique constituents")
    if not 0.995 <= weight_sum <= 1.005:
        raise RuntimeError(f"official 399006 weights sum to {weight_sum:.8f}")

    RAW_DIR.mkdir(parents=True, exist_ok=True)
    raw_path = RAW_DIR / "399006_2026-06-30.xlsx"
    raw_path.write_bytes(content)
    payload: dict[str, object] = {
        "schema_version": "1.0",
        "provider": "深圳证券信息有限公司（国证指数网）",
        "retrieved_at": datetime.now().astimezone().isoformat(),
        "source_url": SOURCE_URL,
        "raw_path": str(raw_path.relative_to(ROOT)).replace("\\", "/"),
        "raw_sha256": hashlib.sha256(content).hexdigest(),
        "index_code": "399006",
        "index_name": "创业板指数",
        "effective_date": "2026-06-30",
        "constituent_count": len(normalized),
        "weight_sum": round(weight_sum, 8),
        "top_ten_weight": round(sum(sorted((row["weight"] for row in normalized), reverse=True)[:10]), 8),
        "historical_signal_eligible": False,
        "reason": "one official month-end snapshot is not a registered 2015-2026 historical series",
        "endpoint_label_warning": "the endpoint is labelled download-history but returned one 2026-06-30 snapshot",
        "rows": normalized,
    }
    output_content = canonical_json(payload)
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_bytes(output_content)
    manifest = {
        "output": str(OUTPUT.relative_to(ROOT)).replace("\\", "/"),
        "sha256": hashlib.sha256(OUTPUT.read_bytes()).hexdigest(),
        "raw_sha256": payload["raw_sha256"],
        "effective_date": payload["effective_date"],
        "constituent_count": payload["constituent_count"],
        "weight_sum": payload["weight_sum"],
        "historical_signal_eligible": False,
    }
    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return manifest


if __name__ == "__main__":
    print(json.dumps(download(), ensure_ascii=False))
