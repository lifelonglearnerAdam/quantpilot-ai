from __future__ import annotations

import hashlib
import html
import json
import re
import time
from datetime import date, datetime
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlparse, urlunparse

import requests


ROOT = Path(__file__).resolve().parent
RAW_DIR = ROOT / "data" / "raw" / "index_rebalance_announcements"
MANIFEST_DIR = ROOT / "data" / "manifests"
BASE = "https://www.csindex.com.cn/csindex-home/announcement/"
SITE_BASE = "https://www.csindex.com.cn/"
START_DATE = date(2015, 1, 1)
MAX_CONSECUTIVE_DETAIL_FAILURES = 5
DOCUMENT_EXTENSIONS = {".csv", ".doc", ".docx", ".pdf", ".xls", ".xlsx", ".zip"}
DOCUMENT_ANCHOR_WORDS = ("下载", "名单", "样本", "成份", "成分", "调整", "权重", "方案", "公告")
SEARCHES = {
    "csi300": "沪深300",
    "csi500": "中证500",
    "dividend": "红利指数",
    "chinext": "创业板指数",
}


class _AnchorParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._href: str | None = None
        self._text: list[str] = []
        self.anchors: list[tuple[str, str]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() != "a" or self._href is not None:
            return
        values = {key.lower(): value for key, value in attrs}
        href = values.get("href")
        if href:
            self._href = href.strip()
            self._text = []

    def handle_data(self, data: str) -> None:
        if self._href is not None:
            self._text.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "a" and self._href is not None:
            self.anchors.append((self._href, " ".join("".join(self._text).split())))
            self._href = None
            self._text = []


def plain_text(content: str) -> str:
    text = re.sub(r"<[^>]+>", " ", content or "")
    return " ".join(html.unescape(text).replace("\u3000", " ").split())


def normalize_official_url(raw_url: str) -> str | None:
    value = html.unescape(raw_url or "").strip()
    if not value or value.startswith(("#", "javascript:", "mailto:")):
        return None
    if value.startswith("//"):
        value = "https:" + value
    elif re.match(r"^www\.csindex\.com\.cn(?:/|$)", value, flags=re.IGNORECASE):
        value = "https://" + value
    absolute = urljoin(SITE_BASE, value)
    parsed = urlparse(absolute)
    host = (parsed.hostname or "").lower()
    if host != "csindex.com.cn" and not host.endswith(".csindex.com.cn"):
        return None
    return urlunparse(("https", parsed.netloc, parsed.path, parsed.params, parsed.query, ""))


def is_document_link(url: str, anchor_text: str) -> bool:
    extension = Path(urlparse(url).path).suffix.lower()
    return extension in DOCUMENT_EXTENSIONS or any(word in anchor_text for word in DOCUMENT_ANCHOR_WORDS)


def extract_content_anchors(content: str) -> list[dict[str, str]]:
    parser = _AnchorParser()
    parser.feed(content or "")
    result = []
    seen = set()
    for raw_url, anchor_text in parser.anchors:
        url = normalize_official_url(raw_url)
        if not url or url in seen or not is_document_link(url, anchor_text):
            continue
        seen.add(url)
        result.append({"source_url": url, "anchor_text": anchor_text})
    return result


def collect_attachment_candidates(detail: dict) -> list[dict[str, object]]:
    candidates: list[dict[str, object]] = []
    seen = set()
    raw_enclosures = detail.get("enclosureList") or []
    if isinstance(raw_enclosures, dict):
        raw_enclosures = [raw_enclosures]
    for attachment in raw_enclosures:
        if not isinstance(attachment, dict):
            continue
        url = normalize_official_url(str(attachment.get("fileUrl") or ""))
        if not url or url in seen:
            continue
        seen.add(url)
        candidates.append({
            "id": attachment.get("id"),
            "file_name": attachment.get("fileName"),
            "source_url": url,
            "source_kind": "enclosure_list",
            "anchor_text": None,
        })
    for anchor in extract_content_anchors(str(detail.get("content") or "")):
        url = anchor["source_url"]
        if url in seen:
            continue
        seen.add(url)
        candidates.append({
            "id": None,
            "file_name": Path(urlparse(url).path).name or None,
            "source_url": url,
            "source_kind": "content_anchor",
            "anchor_text": anchor["anchor_text"],
        })
    return candidates


def infer_extension(content: bytes, file_name: str | None, content_type: str | None) -> str:
    name_extension = Path(file_name or "").suffix.lower()
    content_type = (content_type or "").lower()
    if content.startswith(b"%PDF"):
        return ".pdf"
    if content.startswith(bytes.fromhex("D0CF11E0")):
        return ".xls"
    if content.startswith(b"PK\x03\x04"):
        if name_extension in {".xlsx", ".docx"}:
            return name_extension
        if "spreadsheet" in content_type or "excel" in content_type:
            return ".xlsx"
        return ".zip"
    if name_extension in DOCUMENT_EXTENSIONS:
        return name_extension
    if "pdf" in content_type:
        return ".pdf"
    return ".bin"


def download_candidate(
    session: requests.Session,
    announcement_id: int,
    candidate: dict[str, object],
) -> dict[str, object]:
    url = str(candidate["source_url"])
    record = dict(candidate)
    record.update({
        "content_type": None,
        "http_status": None,
        "bytes": None,
        "sha256": None,
        "local_path": None,
        "download_error": None,
    })
    try:
        response = session.get(url, timeout=60)
        record["http_status"] = response.status_code
        response.raise_for_status()
        content = response.content
        if not content:
            raise RuntimeError("official attachment response was empty")
        content_type = response.headers.get("Content-Type")
        record["content_type"] = content_type
        if b"<html" in content[:500].lower() and Path(urlparse(url).path).suffix.lower() not in {".html", ".htm"}:
            raise RuntimeError("official attachment URL returned an HTML page")
        extension = infer_extension(content, str(candidate.get("file_name") or ""), content_type)
        url_key = hashlib.sha256(url.encode("utf-8")).hexdigest()[:16]
        path = RAW_DIR / f"{announcement_id}_{url_key}{extension}"
        path.write_bytes(content)
        record.update({
            "bytes": len(content),
            "sha256": hashlib.sha256(content).hexdigest(),
            "local_path": str(path.relative_to(ROOT)).replace("\\", "/"),
        })
    except (requests.RequestException, RuntimeError) as error:
        record["download_error"] = str(error)
    return record


def build_manifest(
    search_counts: dict[str, int],
    announcements: list[dict[str, object]],
    run_complete: bool,
    halt_reason: str | None = None,
) -> dict[str, object]:
    return {
        "schema_version": "1.1",
        "provider": "中证指数有限公司官网公告",
        "retrieved_at": datetime.now().astimezone().isoformat(),
        "start_date": START_DATE.isoformat(),
        "run_complete": run_complete,
        "halt_reason": halt_reason,
        "search_counts": search_counts,
        "unique_announcements": len(announcements),
        "announcement_detail_failure_count": sum(
            item["detail_download_error"] is not None for item in announcements
        ),
        "attachment_count": sum(len(item["attachments"]) for item in announcements),
        "downloaded_attachment_count": sum(
            attachment["local_path"] is not None
            for item in announcements
            for attachment in item["attachments"]
        ),
        "failed_attachment_count": sum(
            attachment["download_error"] is not None
            for item in announcements
            for attachment in item["attachments"]
        ),
        "announcements": announcements,
        "historical_weight_coverage": False,
        "limitation": "announcements may reconstruct membership changes, but do not provide a complete daily historical weight series",
    }


def write_manifest(
    search_counts: dict[str, int],
    announcements: list[dict[str, object]],
    run_complete: bool,
    halt_reason: str | None = None,
) -> dict[str, object]:
    payload = build_manifest(search_counts, announcements, run_complete, halt_reason)
    output = MANIFEST_DIR / "index_rebalance_announcements.json"
    output.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return payload


def request_json(session: requests.Session, method: str, url: str, **kwargs) -> dict:
    for attempt in range(3):
        try:
            response = session.request(method, url, timeout=60, **kwargs)
            response.raise_for_status()
            payload = response.json()
            if payload.get("code") == "200":
                return payload
            raise RuntimeError(f"API returned {payload.get('code')}: {payload.get('msg')}")
        except (requests.RequestException, ValueError, RuntimeError):
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)
    raise AssertionError("unreachable")


def list_for_term(session: requests.Session, term: str) -> list[dict]:
    first_payload = {
        "page": {"desc": "", "key": "", "page": 1, "rows": 40, "sortBy": ""},
        "searchInput": term,
        "relatedTopics": ["index_rebalance"],
        "typeList": ["announcement"],
    }
    first = request_json(session, "POST", BASE + "queryAnnouncementByVo", json=first_payload)
    total = int(first.get("total") or 0)
    items = list(first.get("data") or [])
    for page in range(2, (total + 39) // 40 + 1):
        payload = json.loads(json.dumps(first_payload))
        payload["page"]["page"] = page
        time.sleep(0.6)
        result = request_json(session, "POST", BASE + "queryAnnouncementByVo", json=payload)
        items.extend(result.get("data") or [])
    return items


def download() -> dict[str, object]:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    MANIFEST_DIR.mkdir(parents=True, exist_ok=True)
    session = requests.Session()
    session.headers.update({
        "User-Agent": "QuantPilot-Official-Index-Audit/1.0",
        "Referer": "https://www.csindex.com.cn/",
    })
    matches: dict[int, dict] = {}
    search_counts = {}
    for label, term in SEARCHES.items():
        rows = list_for_term(session, term)
        search_counts[label] = len(rows)
        for item in rows:
            published = date.fromisoformat(item["publishDate"])
            if published < START_DATE:
                continue
            item = dict(item)
            item.setdefault("matched_searches", [])
            if item["id"] in matches:
                matches[item["id"]]["matched_searches"].append(label)
            else:
                item["matched_searches"] = [label]
                matches[item["id"]] = item
        time.sleep(0.8)

    announcements = []
    consecutive_detail_failures = 0
    for number, item in enumerate(sorted(matches.values(), key=lambda row: row["publishDate"])):
        if number:
            time.sleep(0.6)
        detail_error = None
        try:
            detail = request_json(
                session,
                "GET",
                BASE + "queryAnnouncementById",
                params={"id": item["id"]},
            ).get("data") or {}
        except (requests.RequestException, ValueError, RuntimeError) as error:
            detail = {}
            detail_error = str(error)
        if detail_error is None:
            consecutive_detail_failures = 0
        else:
            consecutive_detail_failures += 1
        attachments = []
        for candidate in collect_attachment_candidates(detail):
            time.sleep(0.4)
            attachments.append(download_candidate(session, item["id"], candidate))
        announcements.append({
            "id": item["id"],
            "title": detail.get("title") or item.get("title"),
            "publish_date": detail.get("publishDate") or item.get("publishDate"),
            "theme": item.get("theme"),
            "matched_searches": sorted(set(item["matched_searches"])),
            "content_text": plain_text(detail.get("content") or ""),
            "content_source": detail.get("contentSource"),
            "detail_api": BASE + f"queryAnnouncementById?id={item['id']}",
            "detail_download_error": detail_error,
            "attachments": attachments,
        })
        if len(announcements) % 10 == 0:
            write_manifest(search_counts, announcements, run_complete=False)
        if consecutive_detail_failures >= MAX_CONSECUTIVE_DETAIL_FAILURES:
            return write_manifest(
                search_counts,
                announcements,
                run_complete=False,
                halt_reason=(
                    f"provider detail API failed {consecutive_detail_failures} consecutive times; "
                    "stopped to avoid treating rate limiting as missing evidence"
                ),
            )

    return write_manifest(search_counts, announcements, run_complete=True)


if __name__ == "__main__":
    result = download()
    print(json.dumps({
        "unique_announcements": result["unique_announcements"],
        "attachments": sum(len(item["attachments"]) for item in result["announcements"]),
    }, ensure_ascii=False))
