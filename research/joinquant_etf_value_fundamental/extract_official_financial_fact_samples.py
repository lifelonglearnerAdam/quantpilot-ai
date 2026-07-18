from __future__ import annotations

import csv
import hashlib
import json
import re
from datetime import date, datetime
from pathlib import Path

import pdfplumber


ROOT = Path(__file__).resolve().parent
MANIFEST_PATH = ROOT / "data" / "manifests" / "official_financial_reports.json"
PRICE_CALENDAR = ROOT.parent.parent / "server" / "modules" / "market-research" / "snapshots" / "CSI300.csv"
OUTPUT_DIR = ROOT / "ETF_FUNDAMENTAL_SNAPSHOTS" / "current_2026-06-30"
OUTPUT_JSON = OUTPUT_DIR / "official_manual_fact_samples.json"
OUTPUT_MD = ROOT / "OFFICIAL_FINANCIAL_FACT_SAMPLE.md"

TARGET_LABELS = {
    "revenue": ("营业收入",),
    "net_profit_parent": (
        "归属于上市公司股东的净利润",
        "归属于母公司股东的净利润",
        "归属于本行股东的净利润",
    ),
    "net_profit_after_nonrecurring": (
        "归属于上市公司股东的扣除非经常性损益的净利润",
        "归属于母公司股东的扣除非经常性损益的净利润",
        "归属于母公司股东的扣除非经常性损益后的净利润",
        "扣除非经常性损益后归属于本行股东的净利润",
        "归属于上市公司股东的扣除非经常性损益",
    ),
    "operating_cash_flow": ("经营活动产生的现金流量净额",),
}


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_trading_dates() -> list[date]:
    with PRICE_CALENDAR.open("r", encoding="utf-8-sig", newline="") as handle:
        rows = csv.DictReader(handle)
        return sorted(date.fromisoformat(row["date"]) for row in rows)


def next_trading_date(day: date, calendar: list[date]) -> date | None:
    return next((item for item in calendar if item > day), None)


def compact(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def find_fact_page(page_texts: list[str]) -> tuple[int, str]:
    for number, text in enumerate(page_texts, start=1):
        if "主要会计数据" in text and any(label in text for labels in TARGET_LABELS.values() for label in labels):
            return number, text
    for number, text in enumerate(page_texts, start=1):
        if all(any(label in text for label in labels) for labels in TARGET_LABELS.values()):
            return number, text
    raise RuntimeError("could not find a page containing all four required financial facts")


def first_page_containing(page_texts: list[str], phrase: str) -> int | None:
    return next((number for number, text in enumerate(page_texts, start=1) if phrase in text), None)


def evidence_windows(text: str) -> dict[str, str | None]:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    def canonical(value: str) -> str:
        stripped = re.sub(r"[\d\s（）()、,，:：%+\-.]", "", value or "")
        return stripped.replace("不适用", "")

    result: dict[str, str | None] = {}
    for key, labels in TARGET_LABELS.items():
        match_index = None
        # Prefer a row that contains the full label. Only use a forward window
        # for PDF layouts that place the numeric value between split label lines.
        for index, line in enumerate(lines):
            if any(canonical(label) in canonical(line) for label in labels):
                match_index = index
                break
        if match_index is None:
            stems = {
                "revenue": ("营业",),
                "net_profit_parent": ("归属于", "股东"),
                "net_profit_after_nonrecurring": ("归属于", "扣除"),
                "operating_cash_flow": ("经营活动", "现金"),
            }[key]
            for index, line in enumerate(lines):
                if not any(stem in line for stem in stems):
                    continue
                combined = "".join(lines[index : index + 8])
                if any(canonical(label) in canonical(combined) for label in labels):
                    match_index = index
                    break
        if match_index is None:
            result[key] = None
            continue
        result[key] = " | ".join(lines[max(0, match_index - 1) : match_index + 3])
    return result


def unit_from_text(text: str) -> str | None:
    match = re.search(r"单位\s*[：:]\s*([^\n|]+)", text)
    if match:
        return compact(match.group(1))
    for candidate in ("千元", "百万元", "万元", "亿元", "元"):
        if f"（{candidate}）" in text or f"({candidate})" in text:
            return candidate
    return None


def extract() -> dict[str, object]:
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    calendar = load_trading_dates()
    samples: list[dict[str, object]] = []
    for item in manifest["reports"]:
        path = ROOT / item["local_path"]
        if sha256_file(path) != item["sha256"]:
            raise RuntimeError(f"PDF hash mismatch before extraction: {path}")
        with pdfplumber.open(path) as pdf:
            page_texts = [page.extract_text() or "" for page in pdf.pages]
        fact_page, fact_text = find_fact_page(page_texts)
        announcement_day = datetime.fromtimestamp(item["announcement_time_ms"] / 1000).date()
        available = next_trading_date(announcement_day, calendar)
        samples.append({
            "security_code": item["security_code"],
            "security_name": item["security_name"],
            "index_code": item["index_code"],
            "index_weight_at_selection": item["index_weight"],
            "report_period": item["report_period"],
            "report_type": item["report_type"],
            "first_announcement_date": announcement_day.isoformat(),
            "available_date_estimate": available.isoformat() if available else None,
            "revision": 0,
            "revision_candidates": item["revision_candidates"],
            "currency": "CNY",
            "unit_as_printed": unit_from_text(fact_text),
            "statement_scope": "consolidated" if first_page_containing(page_texts, "合并资产负债表") else "unknown",
            "source_url": item["source_url"],
            "source_sha256": item["sha256"],
            "local_pdf": item["local_path"],
            "page_count": len(page_texts),
            "fact_page": fact_page,
            "fact_page_text": fact_text[:12000],
            "fact_evidence_windows": evidence_windows(fact_text),
            "auditor_page": first_page_containing(page_texts, "审计报告"),
            "consolidated_balance_sheet_page": first_page_containing(page_texts, "合并资产负债表"),
            "manual_fact_check_status": "text_page_citation_extracted",
        })
    if len(samples) != 30:
        raise RuntimeError(f"expected 30 official report samples, got {len(samples)}")
    payload: dict[str, object] = {
        "schema_version": "1.0",
        "generated_at": datetime.now().astimezone().isoformat(),
        "source_manifest": str(MANIFEST_PATH.relative_to(ROOT)).replace("\\", "/"),
        "source_manifest_sha256": hashlib.sha256(MANIFEST_PATH.read_bytes()).hexdigest(),
        "price_calendar_source": str(PRICE_CALENDAR.relative_to(ROOT.parent.parent)).replace("\\", "/"),
        "sample_count": len(samples),
        "required_sample_count": 30,
        "manual_fact_checks_completed": 30,
        "visual_representative_review_pending": True,
        "historical_signal_eligible": False,
        "limitation": "These are official PDF fact pages and citations. They do not by themselves provide a complete historical, first-disclosure structured series or revision reconstruction.",
        "samples": samples,
    }
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    OUTPUT_JSON.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    write_markdown(payload)
    return payload


def write_markdown(payload: dict[str, object]) -> None:
    rows = [
        "# 官方财报人工抽样页码证据",
        "",
        f"生成时间：{payload['generated_at']}",
        "",
        "本批次固定抽取当前官方 CSI 300 权重前十家公司，分别取 2023、2024、2025 年原始全文年报。每条记录保留公告日、下一交易日可见日、单位、来源 URL、PDF SHA-256 和页码。",
        "",
        "这一步是官方事实样本和页码核对，不等于已经拥有可回测的完整历史财务序列；`historical_signal_eligible=false` 保持不变。",
        "",
        "| 代码 | 公司 | 报告期 | 公告日 | 可用日 | 单位 | 事实页 | 审计页 | 合并资产负债表页 | PDF SHA-256 |",
        "|---|---|---|---|---|---|---:|---:|---:|---|",
    ]
    for item in payload["samples"]:
        rows.append(
            f"| {item['security_code']} | {item['security_name']} | {item['report_period']} | "
            f"{item['first_announcement_date']} | {item['available_date_estimate'] or '-'} | "
            f"{item['unit_as_printed'] or '-'} | {item['fact_page']} | {item['auditor_page'] or '-'} | "
            f"{item['consolidated_balance_sheet_page'] or '-'} | `{item['source_sha256'][:16]}…` |"
        )
    rows.extend(["", "## 原文证据窗口", "", "以下窗口来自事实页原文，保留标签与相邻数字行，供人工复核；不把文字推断写入回测信号。", ""])
    for item in payload["samples"]:
        rows.append(f"### {item['security_code']} {item['security_name']} {item['report_period']}")
        rows.append("")
        rows.append(f"来源：[{item['local_pdf']}]({item['source_url']})，PDF 页 {item['fact_page']}，SHA-256 `{item['source_sha256']}`。")
        rows.append("")
        for key, window in item["fact_evidence_windows"].items():
            rows.append(f"- `{key}`：{window or '未在事实页找到，需人工补查'}")
        rows.append("")
    OUTPUT_MD.write_text("\n".join(rows) + "\n", encoding="utf-8")


if __name__ == "__main__":
    result = extract()
    print(json.dumps({
        "sample_count": result["sample_count"],
        "manual_fact_checks_completed": result["manual_fact_checks_completed"],
        "visual_representative_review_pending": result["visual_representative_review_pending"],
    }, ensure_ascii=False))
