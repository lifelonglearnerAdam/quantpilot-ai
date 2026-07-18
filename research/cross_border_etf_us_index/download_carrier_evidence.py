from __future__ import annotations

import hashlib
import io
import json
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd
import pdfplumber
import requests

try:
    from .integrity import verify
except ImportError:
    from integrity import verify


ROOT = Path(__file__).resolve().parent
RAW_DIR = ROOT / "data" / "raw" / "carrier"
PRIVATE_DIR = ROOT / "data" / "private"
SNAPSHOT_DIR = ROOT / "data" / "snapshots"
OUTPUT = SNAPSHOT_DIR / "carrier_evidence.json"
AS_OF = "2026-07-17"
SSE_CODES = {"513100", "513300", "513110", "513500", "513650"}
CANDIDATES = (
    "513100",
    "159941",
    "513300",
    "513110",
    "513500",
    "159612",
    "513650",
    "159655",
)


def sha256_bytes(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def get(session: requests.Session, url: str, **kwargs: Any) -> requests.Response:
    last_error: Exception | None = None
    for attempt in range(3):
        try:
            response = session.get(url, timeout=60, **kwargs)
            response.raise_for_status()
            return response
        except requests.RequestException as error:
            last_error = error
            if attempt < 2:
                time.sleep(2**attempt)
    raise RuntimeError(f"request failed: {url}: {last_error}")


def write_raw(name: str, content: bytes) -> dict[str, object]:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    path = RAW_DIR / name
    path.write_bytes(content)
    return {
        "path": str(path.relative_to(ROOT)).replace("\\", "/"),
        "bytes": len(content),
        "sha256": sha256_bytes(content),
    }


def cached_request(
    session: requests.Session,
    name: str,
    url: str,
    **kwargs: Any,
) -> tuple[bytes, str, dict[str, object]]:
    path = RAW_DIR / name
    if path.exists() and path.stat().st_size > 100:
        content = path.read_bytes()
        return content, url, {
            "path": str(path.relative_to(ROOT)).replace("\\", "/"),
            "bytes": len(content),
            "sha256": sha256_bytes(content),
            "cache_reused": True,
        }
    response = get(session, url, **kwargs)
    raw = write_raw(name, response.content)
    raw["cache_reused"] = False
    return response.content, response.url, raw


def compact(value: object) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()


def percent(value: str) -> float | None:
    match = re.search(r"([0-9.]+)%", value)
    return float(match.group(1)) / 100 if match else None


def parse_basic_html(content: bytes) -> dict[str, object]:
    text = content.decode("utf-8", errors="replace")
    tables = pd.read_html(io.StringIO(text))
    selected = None
    for table in tables:
        flattened = " ".join(compact(value) for value in table.values.flatten())
        if "基金全称" in flattened and "管理费率" in flattened:
            selected = table
            break
    if selected is None:
        raise RuntimeError("fund basic page has no metadata table")
    fields: dict[str, str] = {}
    for _, row in selected.iterrows():
        values = list(row)
        if len(values) >= 2:
            fields[compact(values[0])] = compact(values[1])
        if len(values) >= 4:
            fields[compact(values[2])] = compact(values[3])
    return {
        "fund_full_name": fields.get("基金全称"),
        "fund_short_name": fields.get("基金简称"),
        "fund_type": fields.get("基金类型"),
        "issue_date": fields.get("发行日期"),
        "inception_and_initial_scale": fields.get("成立日期/规模"),
        "net_asset_scale": fields.get("净资产规模"),
        "share_scale": fields.get("份额规模"),
        "manager_company": fields.get("基金管理人"),
        "trustee": fields.get("基金托管人"),
        "management_fee_rate": percent(fields.get("管理费率", "")),
        "custody_fee_rate": percent(fields.get("托管费率", "")),
        "benchmark": fields.get("业绩比较基准"),
        "tracking_index": fields.get("跟踪标的"),
    }


def eastmoney_basic(session: requests.Session, code: str) -> dict[str, object]:
    url = f"https://fundf10.eastmoney.com/jbgk_{code}.html"
    content, source_url, raw = cached_request(
        session, f"{code}_eastmoney_basic.html", url
    )
    return {"source_url": source_url, "raw": raw, **parse_basic_html(content)}


def eastmoney_quote(session: requests.Session, code: str) -> dict[str, object]:
    market = "1" if code.startswith("5") else "0"
    url = "https://push2.eastmoney.com/api/qt/stock/get"
    content, source_url, raw = cached_request(
        session,
        f"{code}_eastmoney_quote.json",
        url,
        params={
            "secid": f"{market}.{code}",
            "fields": "f57,f58,f43,f5,f6,f116,f117",
        },
    )
    data = json.loads(content).get("data") or {}
    return {
        "source_url": source_url,
        "raw": raw,
        "code": str(data.get("f57") or code),
        "name": data.get("f58"),
        "latest_price_cny": (
            float(data["f43"]) / 1000 if data.get("f43") is not None else None
        ),
        "latest_volume_shares": data.get("f5"),
        "latest_amount_cny": data.get("f6"),
        "current_market_cap_cny": data.get("f116"),
    }


def eastmoney_klines(
    session: requests.Session, code: str, adjustment: int
) -> tuple[list[dict[str, object]], dict[str, object]]:
    market = "1" if code.startswith("5") else "0"
    content, source_url, raw = cached_request(
        session,
        f"{code}_eastmoney_kline_fqt{adjustment}.json",
        "http://push2his.eastmoney.com/api/qt/stock/kline/get",
        params={
            "secid": f"{market}.{code}",
            "klt": 101,
            "fqt": adjustment,
            "lmt": 5000,
            "end": "20500101",
            "fields1": "f1,f2,f3,f4,f5,f6",
            "fields2": "f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61",
        },
    )
    data = json.loads(content).get("data") or {}
    rows = []
    for value in data.get("klines") or []:
        fields = value.split(",")
        if len(fields) < 7:
            continue
        rows.append(
            {
                "date": fields[0],
                "open": float(fields[1]),
                "close": float(fields[2]),
                "high": float(fields[3]),
                "low": float(fields[4]),
                "volume_shares": float(fields[5]),
                "amount_cny": float(fields[6]),
            }
        )
    return rows, {"source_url": source_url, "raw": raw, "row_count": len(rows)}


def eastmoney_nav(
    session: requests.Session, code: str
) -> tuple[list[dict[str, object]], dict[str, object]]:
    history_url = f"https://fund.eastmoney.com/pingzhongdata/{code}.js?v=20260718"
    content, source_url, raw = cached_request(
        session,
        f"{code}_eastmoney_pingzhongdata.js",
        history_url,
    )
    text = content.decode("utf-8-sig", errors="replace")
    match = re.search(r"var\s+Data_netWorthTrend\s*=\s*(.*?);", text, re.S)
    if not match:
        raise RuntimeError("complete NAV JavaScript has no Data_netWorthTrend")
    history = json.loads(match.group(1))

    latest_content, latest_url, latest_raw = cached_request(
        session,
        f"{code}_eastmoney_nav_latest.json",
        "https://api.fund.eastmoney.com/f10/lsjz",
        params={
            "fundCode": code,
            "pageIndex": 1,
            "pageSize": 20,
            "startDate": "",
            "endDate": AS_OF,
        },
        headers={"Referer": "https://fundf10.eastmoney.com/"},
    )
    latest_payload = json.loads(latest_content)
    latest_data = latest_payload.get("Data") or {}
    status_by_date = {
        str(item.get("FSRQ")): {
            "subscription_status": item.get("SGZT"),
            "redemption_status": item.get("SHZT"),
        }
        for item in latest_data.get("LSJZList") or []
    }
    rows = [
        {
            "date": datetime.fromtimestamp(
                float(item["x"]) / 1000, tz=timezone.utc
            ).date().isoformat(),
            "nav": float(item["y"]),
            "cumulative_nav": None,
            "subscription_status": status_by_date.get(
                datetime.fromtimestamp(
                    float(item["x"]) / 1000, tz=timezone.utc
                ).date().isoformat(),
                {},
            ).get("subscription_status"),
            "redemption_status": status_by_date.get(
                datetime.fromtimestamp(
                    float(item["x"]) / 1000, tz=timezone.utc
                ).date().isoformat(),
                {},
            ).get("redemption_status"),
        }
        for item in history
        if item.get("x") is not None and item.get("y") is not None
    ]
    return rows, {
        "source_url": source_url,
        "raw": raw,
        "latest_status_source_url": latest_url,
        "latest_status_raw": latest_raw,
        "row_count": len(rows),
        "reported_total_count": latest_payload.get("TotalCount"),
    }


def sse_official(session: requests.Session, code: str) -> dict[str, object]:
    overview_response = get(
        session,
        "https://query.sse.com.cn/commonSoaQuery.do",
        params={
            "isPagination": "false",
            "sqlId": "FUND_LIST",
            "fundType": "",
            "fundCode": code,
        },
    )
    overview_raw = write_raw(f"{code}_sse_overview.json", overview_response.content)
    overview_rows = overview_response.json().get("result") or []
    if len(overview_rows) != 1:
        raise RuntimeError(f"{code}: official overview expected one row")

    scale_response = get(
        session,
        "https://query.sse.com.cn/commonQuery.do",
        params={
            "isPagination": "false",
            "sqlId": "COMMON_SSE_ZQPZ_ETFZL_ETFJBXX_JJGM_SEARCH_L",
            "SEC_CODE": code,
            "STAT_DATE": AS_OF,
        },
    )
    scale_raw = write_raw(f"{code}_sse_scale.json", scale_response.content)
    scale_rows = scale_response.json().get("result") or []

    announcement_response = get(
        session,
        "https://query.sse.com.cn/commonQuery.do",
        params={
            "isPagination": "true",
            "pageHelp.pageSize": 200,
            "pageHelp.pageNo": 1,
            "pageHelp.beginPage": 1,
            "pageHelp.cacheSize": 1,
            "pageHelp.endPage": 1,
            "type": "inParams",
            "sqlId": "COMMON_PL_JJXX_JJGG_L",
            "TITLE": "",
            "SECURITY_CODE": code,
            "ORG_BULLETIN_TYPE": "",
            "OTHER_TYPE": "",
            "START_DATE": "2025-01-01",
            "END_DATE": "2026-07-18",
        },
    )
    announcement_raw = write_raw(
        f"{code}_sse_announcements.json", announcement_response.content
    )
    announcements = announcement_response.json().get("result") or []
    premium = [
        item
        for item in announcements
        if "溢价风险提示" in str(item.get("TITLE") or item.get("title") or "")
    ]
    product_response = get(
        session,
        "https://query.sse.com.cn/commonQuery.do",
        params={
            "isPagination": "true",
            "pageHelp.pageSize": 50,
            "pageHelp.pageNo": 1,
            "pageHelp.beginPage": 1,
            "pageHelp.cacheSize": 1,
            "pageHelp.endPage": 1,
            "type": "inParams",
            "sqlId": "COMMON_PL_JJXX_JJGG_L",
            "TITLE": "基金产品资料概要",
            "SECURITY_CODE": code,
            "ORG_BULLETIN_TYPE": "",
            "OTHER_TYPE": "",
            "START_DATE": "2024-01-01",
            "END_DATE": "2026-07-18",
        },
    )
    product_raw = write_raw(
        f"{code}_sse_product_summary_query.json", product_response.content
    )
    product_rows = product_response.json().get("result") or []
    latest_document = None
    if premium:
        item = sorted(
            premium,
            key=lambda row: str(row.get("SSEDATE") or row.get("date") or ""),
            reverse=True,
        )[0]
        path = item.get("URL") or item.get("url") or item.get("BULLETIN_URL")
        if path:
            source_url = "https://www.sse.com.cn" + str(path)
            document_response = get(session, source_url)
            document_raw = write_raw(
                f"{code}_latest_premium_warning.pdf", document_response.content
            )
            excerpt = ""
            with pdfplumber.open(io.BytesIO(document_response.content)) as pdf:
                excerpt = compact(
                    " ".join((page.extract_text() or "") for page in pdf.pages[:3])
                )
            latest_document = {
                "date": item.get("SSEDATE") or item.get("date"),
                "title": item.get("TITLE") or item.get("title"),
                "source_url": source_url,
                "raw": document_raw,
                "excerpt": excerpt[:3000],
            }
    latest_product_summary = None
    if product_rows:
        item = sorted(
            product_rows,
            key=lambda row: str(row.get("SSEDATE") or row.get("date") or ""),
            reverse=True,
        )[0]
        path = item.get("URL") or item.get("url") or item.get("BULLETIN_URL")
        if path:
            source_url = "https://www.sse.com.cn" + str(path)
            document_response = get(session, source_url)
            document_raw = write_raw(
                f"{code}_latest_product_summary.pdf", document_response.content
            )
            full_text = ""
            with pdfplumber.open(io.BytesIO(document_response.content)) as pdf:
                full_text = compact(
                    " ".join((page.extract_text() or "") for page in pdf.pages)
                )
            evidence = {}
            for keyword in ("管理费率", "托管费率", "标的指数", "投资目标"):
                position = full_text.find(keyword)
                if position >= 0:
                    evidence[keyword] = full_text[
                        max(0, position - 120) : position + 500
                    ]
            latest_product_summary = {
                "date": item.get("SSEDATE") or item.get("date"),
                "title": item.get("TITLE") or item.get("title"),
                "source_url": source_url,
                "raw": document_raw,
                "keyword_evidence": evidence,
            }
    return {
        "overview_source_url": overview_response.url,
        "overview_raw": overview_raw,
        "overview": overview_rows[0],
        "scale_source_url": scale_response.url,
        "scale_raw": scale_raw,
        "scale": scale_rows[0] if len(scale_rows) == 1 else None,
        "announcements_source_url": announcement_response.url,
        "announcements_raw": announcement_raw,
        "announcement_count_returned": len(announcements),
        "premium_warning_count_since_2025": len(premium),
        "latest_premium_warning": latest_document,
        "product_summary_query_source_url": product_response.url,
        "product_summary_query_raw": product_raw,
        "product_summary_count": len(product_rows),
        "latest_product_summary": latest_product_summary,
    }


def summarize_market(
    adjusted: list[dict[str, object]],
    unadjusted: list[dict[str, object]],
    nav: list[dict[str, object]],
) -> dict[str, object]:
    adjusted_by_date = {str(item["date"]): item for item in adjusted}
    unadjusted_by_date = {str(item["date"]): item for item in unadjusted}
    nav_by_date = {str(item["date"]): item for item in nav}
    common = sorted(set(unadjusted_by_date) & set(nav_by_date))
    gaps = [
        float(unadjusted_by_date[day]["close"]) / float(nav_by_date[day]["nav"])
        - 1
        for day in common
        if nav_by_date[day].get("nav")
    ]
    amounts = [float(item["amount_cny"]) for item in adjusted]
    latest_nav = max(nav, key=lambda item: str(item["date"])) if nav else None
    return {
        "price_row_count": len(adjusted),
        "first_price_date": adjusted[0]["date"] if adjusted else None,
        "last_price_date": adjusted[-1]["date"] if adjusted else None,
        "nav_row_count": len(nav),
        "first_nav_date": min((str(item["date"]) for item in nav), default=None),
        "last_nav_date": max((str(item["date"]) for item in nav), default=None),
        "same_label_price_nav_common_dates": len(common),
        "latest_same_label_close_nav_gap": gaps[-1] if gaps else None,
        "max_same_label_close_nav_gap": max(gaps) if gaps else None,
        "min_same_label_close_nav_gap": min(gaps) if gaps else None,
        "average_amount_20d_cny": sum(amounts[-20:]) / min(20, len(amounts)) if amounts else None,
        "average_amount_60d_cny": sum(amounts[-60:]) / min(60, len(amounts)) if amounts else None,
        "latest_nav_subscription_status": (
            latest_nav.get("subscription_status") if latest_nav else None
        ),
        "latest_nav_redemption_status": (
            latest_nav.get("redemption_status") if latest_nav else None
        ),
        "gap_limitation": (
            "same-label close/NAV gap is not an intraday premium because QDII NAV has overseas-market timing lag"
        ),
        "adjusted_unadjusted_date_match": set(adjusted_by_date) == set(unadjusted_by_date),
    }


def download() -> dict[str, object]:
    lock = verify()
    if lock["passed"] is not True:
        raise RuntimeError(f"research lock failed: {lock['errors']}")
    session = requests.Session()
    session.headers.update(
        {"User-Agent": "Mozilla/5.0", "Referer": "https://www.sse.com.cn/"}
    )
    records = []
    full_private: dict[str, object] = {}
    errors = []
    for code in CANDIDATES:
        try:
            basic = eastmoney_basic(session, code)
            quote = eastmoney_quote(session, code)
            adjusted, adjusted_manifest = eastmoney_klines(session, code, 1)
            unadjusted, unadjusted_manifest = eastmoney_klines(session, code, 0)
            nav, nav_manifest = eastmoney_nav(session, code)
            official = sse_official(session, code) if code in SSE_CODES else None
            records.append(
                {
                    "code": code,
                    "basic": basic,
                    "quote": quote,
                    "market": summarize_market(adjusted, unadjusted, nav),
                    "adjusted_price_manifest": adjusted_manifest,
                    "unadjusted_price_manifest": unadjusted_manifest,
                    "nav_manifest": nav_manifest,
                    "official_sse": official,
                }
            )
            full_private[code] = {
                "adjusted_prices": adjusted,
                "unadjusted_prices": unadjusted,
                "nav": nav,
            }
        except Exception as error:
            errors.append({"code": code, "error": f"{type(error).__name__}: {error}"})
        time.sleep(2.0)

    PRIVATE_DIR.mkdir(parents=True, exist_ok=True)
    private_path = PRIVATE_DIR / "carrier_history.json"
    private_path.write_text(
        json.dumps(full_private, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    payload = {
        "schema_version": "1.0",
        "generated_at": datetime.now().astimezone().isoformat(),
        "as_of": AS_OF,
        "research_lock": lock,
        "records": records,
        "candidate_count": len(CANDIDATES),
        "successful_candidate_count": len(records),
        "sse_official_identity_count": sum(
            item.get("official_sse") is not None for item in records
        ),
        "errors": errors,
        "private_history_path": str(private_path.relative_to(ROOT)).replace("\\", "/"),
        "private_history_sha256": hashlib.sha256(private_path.read_bytes()).hexdigest(),
        "credentials_saved": False,
        "historical_strategy_results_generated": False,
        "real_money_allowed": False,
    }
    SNAPSHOT_DIR.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    return payload


if __name__ == "__main__":
    result = download()
    print(
        json.dumps(
            {
                "successful_candidate_count": result["successful_candidate_count"],
                "sse_official_identity_count": result["sse_official_identity_count"],
                "errors": len(result["errors"]),
                "historical_strategy_results_generated": result[
                    "historical_strategy_results_generated"
                ],
            },
            ensure_ascii=False,
        )
    )
