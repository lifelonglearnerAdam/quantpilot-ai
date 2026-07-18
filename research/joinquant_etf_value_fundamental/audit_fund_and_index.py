from __future__ import annotations

import csv
import hashlib
import html
import json
import re
import time
from datetime import datetime
from pathlib import Path
from statistics import mean

import pdfplumber
import requests


ROOT = Path(__file__).resolve().parent
REPOSITORY = ROOT.parent.parent
RAW_DIR = ROOT / "data" / "raw" / "fund_carrier"
MANIFEST_DIR = ROOT / "data" / "manifests"
RESULTS_DIR = ROOT / "results"
INDEX_SNAPSHOT = ROOT / "data" / "normalized" / "current_official_index_weights.json"
INDEX_MANIFEST = ROOT / "data" / "manifests" / "normalized_current_index_weights.json"
CHINEXT_MONTH_END = ROOT / "data" / "normalized" / "official_chinext_month_end_2026-06-30.json"
LEGACY_PRICE_DIR = REPOSITORY / "research" / "joinquant_etf_rotation" / "data"
AS_OF = "2026-07-17"

SSE_QUERY = "https://query.sse.com.cn/"
SSE_SITE = "https://www.sse.com.cn"
SSE_QUOTE = "https://yunhq.sse.com.cn:32042/v1/sh1/snap/"
CNINDEX = "https://www.cnindex.com.cn"
EFUNDS_159915 = "https://www.efunds.com.cn/fund/159915.shtml"
SSE_FUNDS = {
    "510300": {"tracking_index": "000300", "asset_class": "equity"},
    "510500": {"tracking_index": "000905", "asset_class": "equity"},
    "510880": {"tracking_index": "000015", "asset_class": "equity"},
    "518880": {"tracking_index": None, "asset_class": "gold"},
}


def sha256_bytes(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def compact(value: str) -> str:
    return re.sub(r"\s+", " ", value or "").strip()


def request_json(session: requests.Session, url: str, params: dict[str, object]) -> tuple[dict, str]:
    for attempt in range(3):
        try:
            response = session.get(url, params=params, timeout=60)
            response.raise_for_status()
            return response.json(), response.url
        except (requests.RequestException, ValueError):
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)
    raise AssertionError("unreachable")


def sse_overview(session: requests.Session, code: str) -> tuple[dict, str]:
    payload, url = request_json(session, SSE_QUERY + "commonSoaQuery.do", {
        "isPagination": "false",
        "sqlId": "FUND_LIST",
        "fundType": "",
        "fundCode": code,
    })
    rows = payload.get("result") or []
    if len(rows) != 1:
        raise RuntimeError(f"{code}: SSE overview expected one row")
    return rows[0], url


def sse_scale(session: requests.Session, code: str) -> tuple[dict, str]:
    payload, url = request_json(session, SSE_QUERY + "commonQuery.do", {
        "isPagination": "false",
        "sqlId": "COMMON_SSE_ZQPZ_ETFZL_ETFJBXX_JJGM_SEARCH_L",
        "SEC_CODE": code,
        "STAT_DATE": AS_OF,
    })
    rows = payload.get("result") or []
    if len(rows) != 1:
        raise RuntimeError(f"{code}: SSE scale expected one row")
    return rows[0], url


def sse_quote(session: requests.Session, code: str) -> tuple[dict, str]:
    select = "name,last,chg_rate,change,amount,volume,open,prev_close,ask,bid,high,low,tradephase,fp_volume,fp_amount,fp_phase,cpxxsubtype"
    payload, url = request_json(session, SSE_QUOTE + code, {"select": select})
    if str(payload.get("date")) != AS_OF.replace("-", ""):
        raise RuntimeError(f"{code}: official quote is not from {AS_OF}")
    return payload, url


def sse_announcements(session: requests.Session, code: str) -> tuple[list[dict], str]:
    payload, url = request_json(session, SSE_QUERY + "commonQuery.do", {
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
        "START_DATE": "2024-01-01",
        "END_DATE": AS_OF,
    })
    return list(payload.get("result") or []), url


def choose_latest(rows: list[dict], include: tuple[str, ...], exclude: tuple[str, ...] = ()) -> dict | None:
    matches = [
        item for item in rows
        if all(word in item.get("TITLE", item.get("title", "")) for word in include)
        and not any(word in item.get("TITLE", item.get("title", "")) for word in exclude)
    ]
    return sorted(matches, key=lambda item: item.get("SSEDATE", item.get("date", "")), reverse=True)[0] if matches else None


def download_document(session: requests.Session, code: str, kind: str, source_url: str) -> dict[str, object]:
    response = session.get(source_url, timeout=120)
    response.raise_for_status()
    content = response.content
    if not content.startswith(b"%PDF"):
        raise RuntimeError(f"{code} {kind}: official document is not a PDF")
    path = RAW_DIR / f"{code}_{kind}.pdf"
    path.write_bytes(content)
    return {
        "kind": kind,
        "source_url": source_url,
        "local_path": str(path.relative_to(ROOT)).replace("\\", "/"),
        "bytes": len(content),
        "sha256": sha256_bytes(content),
    }


def pdf_keyword_evidence(path: Path, keywords: tuple[str, ...]) -> dict[str, object]:
    evidence: dict[str, object] = {}
    full_text_parts: list[str] = []
    with pdfplumber.open(path) as pdf:
        for number, page in enumerate(pdf.pages, start=1):
            text = page.extract_text() or ""
            full_text_parts.append(text)
            for keyword in keywords:
                if keyword in evidence or keyword not in text:
                    continue
                lines = [line.strip() for line in text.splitlines() if line.strip()]
                index = next((i for i, line in enumerate(lines) if keyword in line), 0)
                evidence[keyword] = {
                    "page": number,
                    "excerpt": " | ".join(lines[max(0, index - 2) : index + 5]),
                }
    evidence["full_text"] = "\n".join(full_text_parts)
    return evidence


def parse_percent(text: str, label: str) -> float | None:
    match = re.search(rf"{label}.{{0,80}}?(\d+(?:\.\d+)?)\s*%", compact(text))
    return float(match.group(1)) if match else None


def liquidity_snapshot(code: str) -> dict[str, object]:
    path = LEGACY_PRICE_DIR / f"{code}_20260717.csv"
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        rows = list(csv.DictReader(handle))
    if not rows or rows[-1]["date"] != AS_OF:
        raise RuntimeError(f"{code}: local price snapshot does not end on {AS_OF}")
    amounts = [float(item["amount"]) for item in rows]
    return {
        "source_file": str(path.relative_to(REPOSITORY)).replace("\\", "/"),
        "source_sha256": sha256_bytes(path.read_bytes()),
        "source_level": "registered third-party market snapshot",
        "last_close_pre_adjusted": float(rows[-1]["close"]),
        "average_amount_20d_cny": mean(amounts[-20:]),
        "average_amount_60d_cny": mean(amounts[-60:]),
        "zero_amount_days_60d": sum(value == 0 for value in amounts[-60:]),
    }


def audit_sse_fund(session: requests.Session, code: str, config: dict[str, object]) -> dict[str, object]:
    overview, overview_url = sse_overview(session, code)
    scale, scale_url = sse_scale(session, code)
    quote, quote_url = sse_quote(session, code)
    announcements, announcement_url = sse_announcements(session, code)
    documents: list[dict[str, object]] = []
    selected = {
        "annual_report": choose_latest(announcements, ("2025", "年度报告"), ("摘要", "英文")),
        "product_summary": choose_latest(announcements, ("基金产品资料概要",)),
        "dividend": choose_latest(announcements, ("分红公告",)),
    }
    for kind in ("annual_report", "product_summary"):
        item = selected[kind]
        if not item:
            continue
        source_url = item["URL"] if str(item["URL"]).startswith("http") else SSE_SITE + item["URL"]
        document = download_document(session, code, kind, source_url)
        document.update({"title": item["TITLE"], "announcement_date": item["SSEDATE"]})
        documents.append(document)
        time.sleep(0.4)
    product = next((item for item in documents if item["kind"] == "product_summary"), None)
    annual = next((item for item in documents if item["kind"] == "annual_report"), None)
    product_evidence = pdf_keyword_evidence(ROOT / product["local_path"], ("管理费", "托管费", "收益分配")) if product else {}
    annual_evidence = pdf_keyword_evidence(ROOT / annual["local_path"], ("跟踪误差", "基金份额净值增长率")) if annual else {}
    product_text = str(product_evidence.pop("full_text", ""))
    annual_evidence.pop("full_text", None)
    last_price = float(quote["snap"][1])
    total_shares = float(scale["TOT_VOL"]) * 10_000
    dividend = selected["dividend"]
    return {
        "fund_code": code,
        "asset_class": config["asset_class"],
        "exchange": "XSHG",
        "fund_name": overview.get("secNameFull"),
        "manager": overview.get("companyName"),
        "trustee": overview.get("TRUSTEE_NAME"),
        "listing_date": overview.get("listingDate"),
        "tracking_index_code": overview.get("INDEX_CODE") or config["tracking_index"],
        "tracking_index_name": overview.get("INDEX_NAME"),
        "official_identity_url": overview_url,
        "official_scale": {
            "date": scale["STAT_DATE"],
            "shares": total_shares,
            "source_url": scale_url,
        },
        "official_quote": {
            "date": str(quote["date"]),
            "last": last_price,
            "amount_cny": float(quote["snap"][4]),
            "volume_units": float(quote["snap"][5]),
            "source_url": quote_url,
        },
        "estimated_market_value_cny": total_shares * last_price,
        "management_fee_percent": parse_percent(product_text, "管理费"),
        "custody_fee_percent": parse_percent(product_text, "托管费"),
        "tracking_error_percent": None,
        "tracking_error_evidence": annual_evidence.get("跟踪误差"),
        "dividend_policy_evidence": product_evidence.get("收益分配"),
        "latest_dividend_announcement": ({
            "title": dividend["TITLE"],
            "date": dividend["SSEDATE"],
            "source_url": SSE_SITE + dividend["URL"],
        } if dividend else None),
        "liquidity": liquidity_snapshot(code),
        "announcement_query_url": announcement_url,
        "documents": documents,
        "historical_premium_discount_eligible": False,
        "premium_discount_percent": None,
    }


def efunds_links(page: str) -> list[dict[str, str]]:
    links = []
    for match in re.finditer(r'<a\s+href="(https://cdn\.efunds\.com\.cn/[^\"]+\.pdf)"[^>]*>(.*?)</a>', page, re.S | re.I):
        links.append({"source_url": html.unescape(match.group(1)), "title": compact(re.sub(r"<[^>]+>", "", match.group(2)))})
    return links


def audit_159915(session: requests.Session) -> dict[str, object]:
    response = session.get(EFUNDS_159915, timeout=60)
    response.raise_for_status()
    page = response.content.decode("utf-8")
    page_hash = sha256_bytes(response.content)
    scale_match = re.search(r"基金规模:</td>.*?数据截至(\d{4}-\d{2}-\d{2})：([\d,\.]+)元", page, re.S)
    if not scale_match:
        raise RuntimeError("159915: official manager scale not found")
    links = efunds_links(page)
    selected_links = {
        "annual_report": next((item for item in links if "2025年年度报告" in item["title"] and "摘要" not in item["title"]), None),
        "product_summary": next((item for item in links if "基金产品资料概要" in item["title"]), None),
    }
    documents = []
    for kind, item in selected_links.items():
        if item:
            document = download_document(session, "159915", kind, item["source_url"])
            document["title"] = item["title"]
            documents.append(document)
    product = next((item for item in documents if item["kind"] == "product_summary"), None)
    annual = next((item for item in documents if item["kind"] == "annual_report"), None)
    product_evidence = pdf_keyword_evidence(ROOT / product["local_path"], ("管理费", "托管费", "收益分配")) if product else {}
    annual_evidence = pdf_keyword_evidence(ROOT / annual["local_path"], ("跟踪误差", "基金份额净值增长率")) if annual else {}
    product_evidence.pop("full_text", None)
    annual_evidence.pop("full_text", None)
    fee_match = re.findall(r'<td class="table_left">(管理费|托管费)</td>.*?<td class="table_right">([\d.]+)%</td>', page, re.S)
    fees = {name: float(value) for name, value in fee_match}
    return {
        "fund_code": "159915",
        "asset_class": "equity",
        "exchange": "XSHE",
        "fund_name": "易方达创业板ETF",
        "manager": "易方达基金管理有限公司",
        "trustee": None,
        "listing_date": "20111209",
        "tracking_index_code": "399006",
        "tracking_index_name": "创业板指数",
        "official_identity_url": EFUNDS_159915,
        "official_page_sha256": page_hash,
        "official_scale": {
            "date": scale_match.group(1),
            "assets_cny": float(scale_match.group(2).replace(",", "")),
            "source_url": EFUNDS_159915,
        },
        "official_quote": None,
        "estimated_market_value_cny": float(scale_match.group(2).replace(",", "")),
        "management_fee_percent": fees.get("管理费"),
        "custody_fee_percent": fees.get("托管费"),
        "tracking_error_percent": None,
        "tracking_error_evidence": annual_evidence.get("跟踪误差"),
        "dividend_policy_evidence": product_evidence.get("收益分配"),
        "latest_dividend_announcement": None,
        "liquidity": liquidity_snapshot("159915"),
        "documents": documents,
        "historical_premium_discount_eligible": False,
        "premium_discount_percent": None,
    }


def audit_indices(session: requests.Session) -> dict[str, object]:
    snapshot_content = INDEX_SNAPSHOT.read_bytes()
    snapshot = json.loads(snapshot_content.decode("utf-8"))
    declared = json.loads(INDEX_MANIFEST.read_text(encoding="utf-8"))
    indices = {}
    for code, item in snapshot["indices"].items():
        indices[code] = {
            "name": item["rows"][0]["index_name"],
            "constituent_count": item["constituent_count"],
            "weight_sum": item["weight_sum"],
            "top_ten_weight": sum(row["weight"] for row in item["top_ten"]),
            "snapshot_date": item["constituent_snapshot_date"],
            "weight_date": item["weight_effective_date"],
            "historical_signal_eligible": False,
            "reason": "current snapshot only",
        }
    intro, intro_url = request_json(session, CNINDEX + "/index-intro", {"indexcode": "399006"})
    identity, identity_url = request_json(session, CNINDEX + "/index/selectIndexByCode", {"codeValue": "399006"})
    sample, sample_url = request_json(session, CNINDEX + "/sample-detail/detail", {
        "indexcode": "399006",
        "dateStr": "2026-06",
        "pageNum": 1,
        "rows": 100,
    })
    rows = sample["data"]["rows"]
    numeric_weights = [float(item["weight"]) / 100 for item in rows if item["weight"] != "--"]
    month_end = json.loads(CHINEXT_MONTH_END.read_text(encoding="utf-8"))
    rule_document = download_document(session, "399006", "index_rule", CNINDEX + "/docs/gz_399006.pdf")
    indices["399006"] = {
        "name": identity["data"]["indexfullcname"],
        "constituent_count": month_end["constituent_count"],
        "weight_sum": month_end["weight_sum"],
        "numeric_weight_count": month_end["constituent_count"],
        "top_ten_weight": month_end["top_ten_weight"],
        "snapshot_date": month_end["effective_date"],
        "weight_date": month_end["effective_date"],
        "month_end_source_url": month_end["source_url"],
        "month_end_raw_sha256": month_end["raw_sha256"],
        "current_list_endpoint_probe": {
            "requested_date": "2026-06",
            "returned_date": rows[0]["dateStr"],
            "constituent_count": int(sample["data"]["total"]),
            "numeric_weight_count": len(numeric_weights),
            "numeric_weight_sum": sum(numeric_weights),
            "source_url": sample_url,
        },
        "selection_rule": intro["data"]["xygz"],
        "weight_method": intro["data"]["jsfs"],
        "single_constituent_cap": intro["data"]["qzsx"],
        "rebalance_frequency_per_year": intro["data"]["typl"],
        "identity_source_url": identity_url,
        "intro_source_url": intro_url,
        "sample_source_url": sample_url,
        "rule_document": rule_document,
        "historical_signal_eligible": False,
        "reason": "one complete 2026-06-30 month-end snapshot is registered, but no 2015-2026 historical series exists",
    }
    return {
        "declared_snapshot_sha256": declared["sha256"],
        "actual_snapshot_sha256": sha256_bytes(snapshot_content),
        "snapshot_hash_matches_manifest": declared["sha256"] == sha256_bytes(snapshot_content),
        "indices": indices,
    }


def run() -> dict[str, object]:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    MANIFEST_DIR.mkdir(parents=True, exist_ok=True)
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    session = requests.Session()
    session.headers.update({"User-Agent": "QuantPilot-Official-Fund-Audit/1.0", "Referer": SSE_SITE + "/"})
    funds = []
    for code, config in SSE_FUNDS.items():
        funds.append(audit_sse_fund(session, code, config))
        time.sleep(0.5)
    session.headers["Referer"] = EFUNDS_159915
    funds.append(audit_159915(session))
    session.headers["Referer"] = CNINDEX + "/"
    indices = audit_indices(session)
    blockers = [
        "2015—2026逐期历史指数成分和有效权重仍未注册",
        "中证当前权重规范化文件的实际SHA-256与旁车清单声明不一致",
        "创业板指数仅有2026-06-30一个完整月末权重快照；当前列表接口仍仅10/100条给出数值权重且忽略历史月份",
        "基金历史净值、IOPV与折溢价序列未形成时间点正确快照",
        "基金年报中的跟踪误差证据可引用，但尚未形成逐期结构化历史序列",
        "聚宽文档已确认历史成分/月度权重能力及财务修订偏差，但数据字段、基金佣金和复权仍待登录会话执行核实",
    ]
    payload: dict[str, object] = {
        "schema_version": "1.0",
        "generated_at": datetime.now().astimezone().isoformat(),
        "as_of": AS_OF,
        "funds": funds,
        "index_audit": indices,
        "blocking_findings": blockers,
        "fund_and_index_audit_passed": False,
        "historical_signal_eligible": False,
        "decision": "fail_closed",
    }
    output = RESULTS_DIR / "fund_and_index_audit.json"
    output.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    write_report(payload)
    (MANIFEST_DIR / "fund_carrier_documents.json").write_text(json.dumps({
        "generated_at": payload["generated_at"],
        "documents": [document for fund in funds for document in fund["documents"]],
    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return payload


def write_report(payload: dict[str, object]) -> None:
    rows = [
        "# 基金载体与指数质量审计",
        "",
        f"审计时点：{payload['as_of']}。结论：**当前基金身份、规模、费率与流动性可以核验，但历史成分/权重、基金历史折溢价和清单哈希未通过，继续失败关闭。**",
        "",
        "## 1. 基金载体",
        "",
        "| 基金 | 跟踪对象 | 估算/官方规模 | 管理费 | 托管费 | 20日均成交额 | 60日均成交额 | 历史折溢价可用 |",
        "|---|---|---:|---:|---:|---:|---:|---|",
    ]
    for fund in payload["funds"]:
        rows.append(
            f"| {fund['fund_code']} {fund['fund_name']} | {fund['tracking_index_code'] or '黄金现货'} {fund['tracking_index_name'] or ''} | "
            f"{fund['estimated_market_value_cny'] / 1e8:.2f}亿元 | "
            f"{fund['management_fee_percent'] if fund['management_fee_percent'] is not None else '-'}% | "
            f"{fund['custody_fee_percent'] if fund['custody_fee_percent'] is not None else '-'}% | "
            f"{fund['liquidity']['average_amount_20d_cny'] / 1e8:.2f}亿元 | "
            f"{fund['liquidity']['average_amount_60d_cny'] / 1e8:.2f}亿元 | 否 |"
        )
    rows.extend([
        "",
        "规模口径：159915来自基金管理人披露的基金资产净值；上交所基金以官方总份额×当日官方场内价格估算，只用于流动性/载体量级，不冒充审计净资产。20/60日成交额来自已登记第三方行情快照，原文件哈希写入JSON。",
        "",
        "所有基金均未取得可证明完整、时间点正确的历史IOPV/折溢价序列，因此该字段为缺失而非0；不允许据此回填历史。",
        "",
        "## 2. 指数当前快照",
        "",
        "| 指数 | 当前成分数 | 数值权重条数 | 权重和 | 前十大集中度 | 历史信号资格 |",
        "|---|---:|---:|---:|---:|---|",
    ])
    for code, item in payload["index_audit"]["indices"].items():
        rows.append(
            f"| {code} {item['name']} | {item['constituent_count']} | {item.get('numeric_weight_count', item['constituent_count'])} | "
            f"{item['weight_sum']:.2%} | {item['top_ten_weight']:.2%} | 否：{item['reason']} |"
        )
    rows.extend([
        "",
        "创业板指集中度很高：上表56.96%来自2026-06-30完整100只官方月末文件。另一个当前列表接口在2026-07-17只给前10只数值、其余90只显示`--`并忽略历史月份；该异常仍保留在审计JSON中，不能把`--`当作0。",
        "",
        "## 3. 数据完整性",
        "",
        f"- 中证规范化快照清单声明SHA-256：`{payload['index_audit']['declared_snapshot_sha256']}`。",
        f"- 实际文件SHA-256：`{payload['index_audit']['actual_snapshot_sha256']}`。",
        f"- 是否匹配：`{str(payload['index_audit']['snapshot_hash_matches_manifest']).lower()}`。协议修正额度已用完，本次只记录失败证据，不静默改写。",
        "",
        "## 4. 阻断项",
        "",
    ])
    rows.extend(f"- {item}" for item in payload["blocking_findings"])
    rows.extend([
        "",
        "## 5. 小白结论",
        "",
        "这些ETF目前都能正常交易，规模和成交额足以让1万元账户下单；费率也能从官方材料核对。但这只能说明“基金载体能用”，不能说明“价值策略会赚钱”。历史成分、财报时点、折溢价和哈希证据仍不完整，所以现在仍禁止生成F1/F2/F3历史收益或进入模拟盘。",
        "",
    ])
    (ROOT / "FUND_AND_INDEX_AUDIT.md").write_text("\n".join(rows), encoding="utf-8")


if __name__ == "__main__":
    result = run()
    print(json.dumps({
        "funds": len(result["funds"]),
        "index_snapshot_hash_matches": result["index_audit"]["snapshot_hash_matches_manifest"],
        "fund_and_index_audit_passed": result["fund_and_index_audit_passed"],
    }, ensure_ascii=False))
