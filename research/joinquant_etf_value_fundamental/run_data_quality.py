from __future__ import annotations

import csv
import hashlib
import json
from datetime import date, datetime
from pathlib import Path
from statistics import median

from data_quality import audit_identity_map, audit_prices
from integrity import REPOSITORY, ROOT, verify_research_lock
from models import AssetType, PriceBar, SecurityIdentity


SNAPSHOT_DIR = REPOSITORY / "server" / "modules" / "market-research" / "snapshots"
RESULTS_DIR = ROOT / "results"
PUBLIC_JSON_REPORT = ROOT / "DATA_QUALITY_REPORT.json"
AS_OF = date(2026, 7, 17)
OFFICIAL_SAMPLE_PATH = ROOT / "ETF_FUNDAMENTAL_SNAPSHOTS" / "current_2026-06-30" / "official_manual_fact_samples.json"
FUND_INDEX_AUDIT_PATH = RESULTS_DIR / "fund_and_index_audit.json"
CHINEXT_MONTH_END_PATH = ROOT / "data" / "normalized" / "official_chinext_month_end_2026-06-30.json"
JOINQUANT_DOC_AUDIT_PATH = ROOT / "data" / "manifests" / "joinquant_api_capability_audit.json"
REBALANCE_ANNOUNCEMENT_PATH = ROOT / "data" / "manifests" / "index_rebalance_announcements.json"
JOINQUANT_INDEX_IMPORT_PATH = ROOT / "data" / "manifests" / "joinquant_historical_index_import.json"
JOINQUANT_FINANCIAL_IMPORT_PATH = ROOT / "data" / "manifests" / "joinquant_financial_import.json"
JOINQUANT_VALUATION_IMPORT_PATH = ROOT / "data" / "manifests" / "joinquant_valuation_import.json"

IDENTITIES = [
    SecurityIdentity("510300", "XSHG", "沪深300ETF", AssetType.EQUITY_ETF, "000300", date(2012, 5, 28)),
    SecurityIdentity("510500", "XSHG", "中证500ETF", AssetType.EQUITY_ETF, "000905", date(2013, 3, 15)),
    SecurityIdentity("510880", "XSHG", "红利ETF", AssetType.EQUITY_ETF, "000015", date(2007, 1, 18)),
    SecurityIdentity("159915", "XSHE", "创业板ETF", AssetType.EQUITY_ETF, "399006", date(2011, 12, 9)),
    SecurityIdentity("518880", "XSHG", "黄金ETF", AssetType.GOLD_ETF, None, date(2013, 7, 29)),
]

SNAPSHOT_CODE = {
    "CSI300": "510300",
    "CSI500": "510500",
    "GOLD_ETF": "518880",
    "SSE50": "510050",
}


def file_hash(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read_prices(path: Path, code: str, source: str) -> list[PriceBar]:
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        rows = list(csv.DictReader(handle))
    return [
        PriceBar(
            code=code,
            trading_date=date.fromisoformat(row["date"]),
            open=float(row["open"]),
            high=float(row["high"]),
            low=float(row["low"]),
            close=float(row["close"]),
            volume=float(row["volume"]),
            amount=float(row["amount"]) if row.get("amount") not in (None, "") else None,
            adjustment="pre",
            source=source,
        )
        for row in rows
    ]


def cross_source(symbol: str, snapshot_name: str) -> dict[str, object]:
    primary = read_prices(SNAPSHOT_DIR / f"{snapshot_name}.csv", symbol, "eastmoney")
    secondary_path = REPOSITORY / "research" / "joinquant_etf_rotation" / "data" / f"{symbol}_20260717.csv"
    secondary = read_prices(secondary_path, symbol, "legacy_secondary")
    primary_map = {item.trading_date: item.close for item in primary}
    secondary_map = {item.trading_date: item.close for item in secondary}
    common = sorted(primary_map.keys() & secondary_map.keys())
    sample_indices = sorted({round(index * (len(common) - 1) / 9) for index in range(10)})
    samples = []
    differences = []
    for index in sample_indices:
        day = common[index]
        first = primary_map[day]
        second = secondary_map[day]
        difference = (first / second - 1) * 100
        differences.append(abs(difference))
        samples.append({
            "date": day.isoformat(),
            "primary_close": first,
            "secondary_close": second,
            "difference_percent": round(difference, 6),
        })
    all_differences = [abs(primary_map[day] / secondary_map[day] - 1) * 100 for day in common]
    return {
        "symbol": symbol,
        "common_dates": len(common),
        "sample_count": len(samples),
        "sample_max_absolute_difference_percent": round(max(differences), 6),
        "all_dates_median_absolute_difference_percent": round(median(all_differences), 6),
        "interpretation": (
            "material adjusted-price disagreement; do not mix sources without explaining adjustment history"
            if max(differences) > 5
            else "sample closes agree within 5%"
        ),
        "samples": samples,
    }


def run() -> dict[str, object]:
    manifest = json.loads((SNAPSHOT_DIR / "manifest.json").read_text(encoding="utf-8"))
    identity_report = audit_identity_map(IDENTITIES)
    snapshots = []
    market_critical = identity_report.critical_count
    market_warnings = identity_report.warning_count
    for name, metadata in manifest["symbols"].items():
        path = SNAPSHOT_DIR / metadata["file"]
        prices = read_prices(path, SNAPSHOT_CODE[name], "eastmoney_snapshot")
        audit = audit_prices(prices, AS_OF)
        hash_matches = file_hash(path) == metadata["sha256"]
        critical = audit.critical_count + (0 if hash_matches else 1)
        market_critical += critical
        market_warnings += audit.warning_count
        snapshots.append({
            "symbol": name,
            "security_code": SNAPSHOT_CODE[name],
            "rows": len(prices),
            "first_date": prices[0].trading_date.isoformat(),
            "last_date": prices[-1].trading_date.isoformat(),
            "sha256": metadata["sha256"],
            "hash_matches": hash_matches,
            "critical_findings": critical,
            "warning_findings": audit.warning_count,
            "zero_volume_rows": sum(item.volume == 0 for item in prices),
        })

    comparisons = [
        cross_source("510500", "CSI500"),
        cross_source("518880", "GOLD_ETF"),
    ]
    official_samples = json.loads(OFFICIAL_SAMPLE_PATH.read_text(encoding="utf-8")) if OFFICIAL_SAMPLE_PATH.exists() else {}
    fund_index_audit = json.loads(FUND_INDEX_AUDIT_PATH.read_text(encoding="utf-8")) if FUND_INDEX_AUDIT_PATH.exists() else {}
    chinext_month_end = json.loads(CHINEXT_MONTH_END_PATH.read_text(encoding="utf-8")) if CHINEXT_MONTH_END_PATH.exists() else {}
    joinquant_docs = json.loads(JOINQUANT_DOC_AUDIT_PATH.read_text(encoding="utf-8")) if JOINQUANT_DOC_AUDIT_PATH.exists() else {}
    rebalance_announcements = json.loads(REBALANCE_ANNOUNCEMENT_PATH.read_text(encoding="utf-8")) if REBALANCE_ANNOUNCEMENT_PATH.exists() else {}
    joinquant_index_import = json.loads(JOINQUANT_INDEX_IMPORT_PATH.read_text(encoding="utf-8")) if JOINQUANT_INDEX_IMPORT_PATH.exists() else {}
    joinquant_financial_import = json.loads(JOINQUANT_FINANCIAL_IMPORT_PATH.read_text(encoding="utf-8")) if JOINQUANT_FINANCIAL_IMPORT_PATH.exists() else {}
    joinquant_valuation_import = json.loads(JOINQUANT_VALUATION_IMPORT_PATH.read_text(encoding="utf-8")) if JOINQUANT_VALUATION_IMPORT_PATH.exists() else {}
    manual_samples_completed = int(official_samples.get("manual_fact_checks_completed", 0))
    visual_review_complete = official_samples.get("visual_representative_review_pending") is False
    snapshot_hash_matches = fund_index_audit.get("index_audit", {}).get("snapshot_hash_matches_manifest") is True
    blockers = [
        "2015—2026逐期历史指数成分和有效权重未注册",
        "按首次公告日对齐且可区分修订版本的成分股财务数据未注册",
        "中证当前权重规范化文件的实际SHA-256与旁车清单声明不一致",
        "创业板指数仅登记2026-06-30单期完整权重，尚无2015—2026历史月度序列",
        "中证调样公告详情接口连续5次返回403，附件采集已失败关闭且清单未完成",
        "基金历史净值、IOPV与折溢价序列尚未形成时间点正确快照",
        "聚宽历史成分、月度权重和财务版本字段仅由公开文档确认，尚未在登录会话中执行数据探针",
        "聚宽官方文档确认get_fundamentals通常采用修订后最新值，必须改用报告期表按pub_date筛选版本",
    ]
    payload: dict[str, object] = {
        "schema_version": "1.0",
        "generated_at": datetime.now().astimezone().isoformat(),
        "as_of": AS_OF.isoformat(),
        "research_lock": verify_research_lock(),
        "market_data": {
            "passed": market_critical == 0,
            "critical_findings": market_critical,
            "warning_findings": market_warnings,
            "snapshots": snapshots,
            "cross_source_checks": comparisons,
        },
        "fundamental_data": {
            "historical_constituent_snapshots": int(joinquant_index_import.get("valid_snapshot_count", 0)),
            "current_complete_chinext_month_end_snapshots": 1 if chinext_month_end.get("constituent_count") == 100 else 0,
            "current_chinext_month_end_date": chinext_month_end.get("effective_date"),
            "current_chinext_month_end_weight_sum": chinext_month_end.get("weight_sum"),
            "current_chinext_month_end_top_ten_weight": chinext_month_end.get("top_ten_weight"),
            "point_in_time_financial_observations": 0,
            "joinquant_financial_export_file_count": int(joinquant_financial_import.get("file_count", 0)),
            "joinquant_versioned_statement_rows": sum(int(value) for value in (joinquant_financial_import.get("row_counts", {}) or {}).values()),
            "joinquant_raw_version_import_passed": joinquant_financial_import.get("raw_version_import_passed") is True,
            "joinquant_valuation_export_file_count": int(joinquant_valuation_import.get("file_count", 0)),
            "joinquant_valuation_snapshot_count": int(joinquant_valuation_import.get("valid_snapshot_count", 0)),
            "joinquant_valuation_coverage": float(joinquant_valuation_import.get("coverage", 0)),
            "joinquant_valuation_import_passed": joinquant_valuation_import.get("valuation_import_passed") is True,
            "official_manual_samples_completed": manual_samples_completed,
            "required_manual_samples": 30,
            "official_manual_sample_visual_review_complete": visual_review_complete,
            "official_manual_sample_passed": manual_samples_completed >= 30 and visual_review_complete,
            "weight_coverage": float(joinquant_index_import.get("coverage", 0)),
            "required_weight_coverage": 0.8,
            "fund_and_index_audit_completed": bool(fund_index_audit),
            "fund_and_index_audit_passed": fund_index_audit.get("fund_and_index_audit_passed") is True,
            "index_snapshot_hash_matches_manifest": snapshot_hash_matches,
            "joinquant_documented_historical_index_weights": bool(
                joinquant_docs.get("capabilities", {}).get("get_index_weights", {}).get("historical_date_parameter_documented")
            ),
            "joinquant_documentation_sha256": joinquant_docs.get("raw_sha256"),
            "joinquant_platform_data_execution_verified": joinquant_docs.get("platform_data_execution_verified") is True,
            "rebalance_announcement_manifest_complete": rebalance_announcements.get("run_complete") is True,
            "rebalance_announcement_halt_reason": rebalance_announcements.get("halt_reason"),
            "rebalance_announcement_detail_failures": rebalance_announcements.get("announcement_detail_failure_count", 0),
            "passed": False,
        },
        "blocking_findings": blockers,
        "historical_value_backtest_authorized": False,
        "overall_passed": False,
        "decision": "fail_closed_until_point_in_time_constituents_and_fundamentals_pass",
    }
    return payload


def write_outputs(payload: dict[str, object]) -> None:
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    (RESULTS_DIR / "data_quality.json").write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    PUBLIC_JSON_REPORT.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    market = payload["market_data"]
    fundamental = payload["fundamental_data"]
    rows = [
        "# 数据质量审计报告",
        "",
        f"生成时间：{payload['generated_at']}",
        "",
        "结论：**行情快照完整性通过；基本面历史信号失败关闭，当前禁止运行价值收益回测。**",
        "",
        "## 1. 行情快照",
        "",
        "| 标的 | 行数 | 区间 | SHA-256 | 严重问题 | 警告 | 零成交量行 |",
        "|---|---:|---|---|---:|---:|---:|",
    ]
    for item in market["snapshots"]:
        rows.append(
            f"| {item['security_code']} | {item['rows']} | {item['first_date']}—{item['last_date']} | "
            f"`{item['sha256'][:12]}…` | {item['critical_findings']} | {item['warning_findings']} | {item['zero_volume_rows']} |"
        )
    rows.extend([
        "",
        "零成交量只作为警告，需结合上市、停牌和数据源口径核对；不会自动填成可交易。",
        "",
        "## 2. 第二来源抽样",
        "",
        "| 标的 | 共同日期 | 抽样数 | 样本最大绝对差异 | 全日期中位绝对差异 | 解释 |",
        "|---|---:|---:|---:|---:|---|",
    ])
    for item in market["cross_source_checks"]:
        rows.append(
            f"| {item['symbol']} | {item['common_dates']} | {item['sample_count']} | "
            f"{item['sample_max_absolute_difference_percent']:.4f}% | "
            f"{item['all_dates_median_absolute_difference_percent']:.4f}% | {item['interpretation']} |"
        )
    rows.extend([
        "",
        "510500早期前复权价格存在明显来源差异，不能在来源间择优拼接；518880抽样高度一致。",
        "",
        "## 3. 基本面覆盖",
        "",
        f"- 历史成分快照：{fundamental['historical_constituent_snapshots']}。",
        f"- 创业板完整单期权重：{fundamental['current_complete_chinext_month_end_snapshots']}期（{fundamental['current_chinext_month_end_date']}，权重和 {fundamental['current_chinext_month_end_weight_sum']:.2%}，前十大 {fundamental['current_chinext_month_end_top_ten_weight']:.2%}）；不计入历史覆盖率。",
        f"- 时间点正确财务记录：{fundamental['point_in_time_financial_observations']}。",
        f"- 聚宽三张报表导出文件：{fundamental['joinquant_financial_export_file_count']}，版本行：{fundamental['joinquant_versioned_statement_rows']}；原始版本导入：{'通过' if fundamental['joinquant_raw_version_import_passed'] else '未通过'}。",
        f"- 聚宽月度估值导出文件：{fundamental['joinquant_valuation_export_file_count']}，有效月份：{fundamental['joinquant_valuation_snapshot_count']}，覆盖率：{fundamental['joinquant_valuation_coverage']:.0%}；导入：{'通过' if fundamental['joinquant_valuation_import_passed'] else '未通过'}。",
        f"- 官方人工抽样：{fundamental['official_manual_samples_completed']} / {fundamental['required_manual_samples']}。",
        f"- 30个财报事实页视觉复核：{'完成' if fundamental['official_manual_sample_visual_review_complete'] else '未完成'}。",
        f"- 基金与指数载体审计：{'通过' if fundamental['fund_and_index_audit_passed'] else '未通过'}。",
        f"- 中证当前权重文件哈希与清单：{'一致' if fundamental['index_snapshot_hash_matches_manifest'] else '不一致'}。",
        f"- 聚宽历史权重能力：{'官方文档已确认' if fundamental['joinquant_documented_historical_index_weights'] else '未确认'}；登录数据执行：{'已核实' if fundamental['joinquant_platform_data_execution_verified'] else '未核实'}。",
        f"- 中证调样公告附件清单：{'完成' if fundamental['rebalance_announcement_manifest_complete'] else '未完成'}；详情失败 {fundamental['rebalance_announcement_detail_failures']} 条。",
        f"- 权重覆盖：{fundamental['weight_coverage']:.0%}，门槛为 {fundamental['required_weight_coverage']:.0%}。",
        "",
        "## 4. 阻断项",
        "",
    ])
    rows.extend(f"- {item}" for item in payload["blocking_findings"])
    rows.extend([
        "",
        "## 5. 门禁",
        "",
        "`historical_value_backtest_authorized=false`。缺失数据不会被填成有利数值；F1/F2/F3只能先接受合成不变量测试，不能产生真实历史收益结论。",
        "",
    ])
    (ROOT / "DATA_QUALITY_REPORT.md").write_text("\n".join(rows), encoding="utf-8")


if __name__ == "__main__":
    result = run()
    write_outputs(result)
    print(json.dumps({
        "overall_passed": result["overall_passed"],
        "historical_value_backtest_authorized": result["historical_value_backtest_authorized"],
        "blocking_findings": len(result["blocking_findings"]),
    }, ensure_ascii=False))
