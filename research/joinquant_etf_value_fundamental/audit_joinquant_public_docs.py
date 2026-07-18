from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime
from html.parser import HTMLParser
from pathlib import Path

import requests


ROOT = Path(__file__).resolve().parent
RAW_DIR = ROOT / "data" / "raw" / "joinquant_public_docs"
MANIFEST = ROOT / "data" / "manifests" / "joinquant_api_capability_audit.json"
HELP_PAGE = "https://www.joinquant.com/help/api/help?name=JQData"
CONTENT_API = "https://www.joinquant.com/help/api/getContent?name=JQData"


class _TextExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []

    def handle_data(self, data: str) -> None:
        if data.strip():
            self.parts.append(data.strip())


def clean_html(fragment: str) -> str:
    parser = _TextExtractor()
    parser.feed(fragment)
    return " ".join(" ".join(parser.parts).split())


def method_excerpt(content: str, method: str) -> str:
    marker = re.search(
        rf"<span\s+id\s*=\s*[\"']?[^\"'>]*\b{re.escape(method)}\b[^\"'>]*[\"']?\s*>",
        content,
        flags=re.IGNORECASE,
    )
    if not marker:
        raise RuntimeError(f"official JoinQuant documentation no longer contains {method}")
    start = content.rfind('<div class="group">', 0, marker.start())
    if start < 0:
        start = max(0, marker.start() - 500)
    possible_ends = [
        value for value in (
            content.find('<div class="group">', marker.end()),
            content.find("</section>", marker.end()),
        )
        if value >= 0
    ]
    end = min(possible_ends) if possible_ends else min(len(content), marker.end() + 6000)
    return clean_html(content[start:end])


def phrase_excerpt(content: str, phrase: str, length: int = 3500) -> str:
    position = content.find(phrase)
    if position < 0:
        raise RuntimeError(f"official JoinQuant documentation no longer contains: {phrase}")
    return clean_html(content[position:position + length])


def download() -> dict[str, object]:
    session = requests.Session()
    session.headers.update({"User-Agent": "QuantPilot-Public-Documentation-Audit/1.0"})
    page = session.get(HELP_PAGE, timeout=60)
    page.raise_for_status()
    token_match = re.search(
        r'window\.tokenData=\{name:"token",value:"([^"]+)"',
        page.text,
    )
    if not token_match:
        raise RuntimeError("public JoinQuant documentation page token was not found")
    response = session.get(
        CONTENT_API,
        params={"token": token_match.group(1)},
        headers={"Referer": HELP_PAGE},
        timeout=90,
    )
    response.raise_for_status()
    body = response.json()
    if body.get("code") != "00000" or not body.get("data"):
        raise RuntimeError(f"public JoinQuant documentation API returned {body.get('code')}")
    content = str(body["data"])
    raw = content.encode("utf-8")
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    raw_path = RAW_DIR / "JQData.html"
    raw_path.write_bytes(raw)

    payload: dict[str, object] = {
        "schema_version": "1.0",
        "retrieved_at": datetime.now().astimezone().isoformat(),
        "provider": "聚宽 JoinQuant 官方公开 API 文档",
        "help_page": HELP_PAGE,
        "content_api": CONTENT_API,
        "raw_snapshot": str(raw_path.relative_to(ROOT)).replace("\\", "/"),
        "raw_bytes": len(raw),
        "raw_sha256": hashlib.sha256(raw).hexdigest(),
        "credentials_or_session_saved": False,
        "capabilities": {
            "get_index_stocks": {
                "historical_date_parameter_documented": True,
                "excerpt": method_excerpt(content, "get_index_stocks"),
            },
            "get_index_weights": {
                "historical_date_parameter_documented": True,
                "frequency": "monthly",
                "documented_coverage": "2005-present",
                "nearest_date_fallback_documented": True,
                "required_guard": "reject any returned date later than the requested date and disclose the actual snapshot date",
                "excerpt": method_excerpt(content, "get_index_weights"),
            },
            "get_history_fundamentals": {
                "watch_date_documented": True,
                "watch_date_semantics": "reports published on or before the observation date",
                "excerpt": method_excerpt(content, "get_history_fundamentals"),
            },
            "financial_revision_identity": {
                "get_fundamentals_fully_point_in_time": False,
                "bias": "official documentation says revised quarterly data are generally stored as the latest update, with some older exceptions",
                "report_period_tables_offer_version_fields": [
                    "pub_date",
                    "source_id",
                    "end_date",
                    "report_type",
                ],
                "required_guard": "query report-period tables, retain all versions, and select only rows whose pub_date is on or before the decision date",
                "excerpt": phrase_excerpt(content, "上市公司的财报如果后来有修改"),
            },
        },
        "platform_data_execution_verified": False,
        "decision": "documented_capability_only_until_a_logged_in_platform_probe_verifies_returned_dates_fields_and_coverage",
    }
    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return payload


if __name__ == "__main__":
    result = download()
    print(json.dumps({
        "raw_sha256": result["raw_sha256"],
        "platform_data_execution_verified": result["platform_data_execution_verified"],
        "decision": result["decision"],
    }, ensure_ascii=False))
