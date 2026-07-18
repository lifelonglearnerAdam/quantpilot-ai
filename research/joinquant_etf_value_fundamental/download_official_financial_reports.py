from __future__ import annotations

import hashlib
import json
import re
import time
from datetime import datetime
from pathlib import Path

import requests


ROOT = Path(__file__).resolve().parent
RAW_DIR = ROOT / "data" / "manual_reports"
MANIFEST_DIR = ROOT / "data" / "manifests"
INDEX_SNAPSHOT = ROOT / "data" / "normalized" / "current_official_index_weights.json"
STOCK_DIRECTORY_URL = "https://www.cninfo.com.cn/new/data/szse_stock.json"
QUERY_URL = "https://www.cninfo.com.cn/new/hisAnnouncement/query"
PDF_BASE = "https://static.cninfo.com.cn/"
REPORT_YEARS = (2023, 2024, 2025)


def sha256_bytes(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def normalized_title(value: str) -> str:
    without_tags = re.sub(r"<[^>]+>", "", value or "")
    return re.sub(r"\s", "", without_tags)


def is_full_annual_report(title: str, year: int) -> bool:
    normalized = normalized_title(title)
    forbidden = ("摘要", "英文", "修订", "更正", "取消")
    standard_suffix = re.search(rf"{year}年?年度报告$", normalized) is not None
    official_duplicate_report_word = normalized.endswith(f"{year}年年报报告")
    annual_report_suffix = standard_suffix or official_duplicate_report_word
    return annual_report_suffix and not any(word in normalized for word in forbidden)


def report_query_params(code: str, org_id: str) -> dict[str, str | int]:
    is_shanghai = code.startswith(("6", "9"))
    return {
        "pageNum": 1,
        "pageSize": 50,
        "column": "sse" if is_shanghai else "szse",
        "tabName": "fulltext",
        "plate": "sh" if is_shanghai else "sz",
        "stock": f"{code},{org_id}",
        "searchkey": "",
        "secid": "",
        "category": "category_ndbg_szsh;",
        "trade": "",
        "seDate": "2024-01-01~2026-07-17",
        "sortName": "",
        "sortType": "",
        "isHLtitle": "true",
    }


def request_json(
    session: requests.Session,
    method: str,
    url: str,
    *,
    attempts: int = 3,
    **kwargs: object,
) -> dict:
    last_error: Exception | None = None
    for attempt in range(attempts):
        try:
            response = session.request(method, url, timeout=60, **kwargs)
            response.raise_for_status()
            return response.json()
        except (requests.RequestException, ValueError) as error:
            last_error = error
            if attempt + 1 < attempts:
                time.sleep(2**attempt)
    assert last_error is not None
    raise last_error


def current_csi300_top_ten() -> tuple[str, list[dict[str, object]]]:
    content = INDEX_SNAPSHOT.read_bytes()
    payload = json.loads(content.decode("utf-8"))
    rows = payload["indices"]["000300"]["top_ten"]
    if len(rows) != 10:
        raise RuntimeError("official CSI 300 snapshot does not contain ten selected constituents")
    return sha256_bytes(content), rows


def choose_report(candidates: list[dict], year: int) -> dict:
    exact = [item for item in candidates if is_full_annual_report(item.get("announcementTitle", ""), year)]
    if len(exact) != 1:
        titles = [item.get("announcementTitle") for item in candidates]
        raise RuntimeError(f"expected one exact {year} annual report, found {len(exact)}: {titles}")
    return exact[0]


def download() -> dict[str, object]:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    MANIFEST_DIR.mkdir(parents=True, exist_ok=True)
    session = requests.Session()
    session.headers.update({
        "User-Agent": "QuantPilot-Official-Financial-Audit/1.0",
        "Referer": "https://www.cninfo.com.cn/",
    })

    directory_response = session.get(STOCK_DIRECTORY_URL, timeout=60)
    directory_response.raise_for_status()
    directory_content = directory_response.content
    directory = directory_response.json()["stockList"]
    directory_by_code = {item["code"]: item for item in directory}
    index_sha256, selected_rows = current_csi300_top_ten()
    reports: list[dict[str, object]] = []

    for company_number, constituent in enumerate(selected_rows):
        code = str(constituent["constituent_code"]).split(".")[0]
        identity = directory_by_code.get(code)
        if not identity:
            raise RuntimeError(f"CNInfo security directory has no identity for {code}")
        if company_number:
            time.sleep(0.7)
        query_payload = request_json(
            session,
            "POST",
            QUERY_URL,
            data=report_query_params(code, identity["orgId"]),
        )
        candidates = list(query_payload.get("announcements") or [])
        for year in REPORT_YEARS:
            selected = choose_report(candidates, year)
            source_url = PDF_BASE + selected["adjunctUrl"]
            time.sleep(0.5)
            response = session.get(source_url, timeout=120)
            response.raise_for_status()
            content = response.content
            if not content.startswith(b"%PDF"):
                raise RuntimeError(f"{code} {year}: official attachment is not a PDF")
            path = RAW_DIR / f"{code}_{year}_annual_{selected['announcementId']}.pdf"
            path.write_bytes(content)
            revision_candidates = [
                {
                    "announcement_id": item.get("announcementId"),
                    "announcement_title": item.get("announcementTitle"),
                    "announcement_time_ms": item.get("announcementTime"),
                    "source_url": PDF_BASE + item.get("adjunctUrl", ""),
                }
                for item in candidates
                if f"{year}年年度报告" in normalized_title(item.get("announcementTitle", ""))
                and not is_full_annual_report(item.get("announcementTitle", ""), year)
                and "摘要" not in normalized_title(item.get("announcementTitle", ""))
            ]
            reports.append({
                "security_code": code,
                "security_name": constituent["constituent_name"],
                "index_code": "000300",
                "index_weight": constituent["weight"],
                "report_period": f"{year}-12-31",
                "report_type": "annual_report",
                "announcement_id": selected["announcementId"],
                "announcement_time_ms": selected["announcementTime"],
                "announcement_title": selected["announcementTitle"],
                "source_url": source_url,
                "local_path": str(path.relative_to(ROOT)).replace("\\", "/"),
                "bytes": len(content),
                "sha256": sha256_bytes(content),
                "statement_scope_expected": "consolidated",
                "selected_original_exact_title": True,
                "revision_candidates": revision_candidates,
                "manual_fact_check_status": "pending_page_citation_review",
            })

    payload: dict[str, object] = {
        "schema_version": "1.0",
        "provider": "巨潮资讯网（中国证监会指定上市公司信息披露网站）",
        "retrieved_at": datetime.now().astimezone().isoformat(),
        "selection_rule": "2026-06-30 official CSI 300 close-weight top ten; no performance-based company selection",
        "selection_snapshot": str(INDEX_SNAPSHOT.relative_to(ROOT)).replace("\\", "/"),
        "selection_snapshot_sha256": index_sha256,
        "stock_directory_url": STOCK_DIRECTORY_URL,
        "stock_directory_sha256": sha256_bytes(directory_content),
        "query_url": QUERY_URL,
        "companies": len(selected_rows),
        "report_periods": len(REPORT_YEARS),
        "report_files": len(reports),
        "all_downloads_are_pdf": len(reports) == 30,
        "manual_fact_checks_completed": 0,
        "historical_signal_eligible": False,
        "limitation": "Official annual reports establish manual truth samples only; a point-in-time structured financial series and revision identity are still required before historical signals.",
        "reports": reports,
    }
    output = MANIFEST_DIR / "official_financial_reports.json"
    output.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return payload


if __name__ == "__main__":
    result = download()
    print(json.dumps({
        "companies": result["companies"],
        "report_files": result["report_files"],
        "manual_fact_checks_completed": result["manual_fact_checks_completed"],
    }, ensure_ascii=False))
