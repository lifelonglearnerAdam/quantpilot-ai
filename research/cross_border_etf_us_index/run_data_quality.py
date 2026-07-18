from __future__ import annotations

import json
from datetime import date, datetime
from pathlib import Path
from typing import Any

try:
    from .integrity import verify
except ImportError:
    from integrity import verify


ROOT = Path(__file__).resolve().parent
SNAPSHOT_DIR = ROOT / "data" / "snapshots"
PRIVATE_DIR = ROOT / "data" / "private"
OUTPUT_JSON = ROOT / "DATA_QUALITY_REPORT.json"
OUTPUT_MD = ROOT / "DATA_QUALITY_REPORT.md"
SELECTION_JSON = ROOT / "CARRIER_SELECTION.json"
SELECTION_MD = ROOT / "CARRIER_SELECTION.md"
AS_OF = date(2026, 7, 18)

INDEX_FAMILY = {
    "513100": "NASDAQ-100",
    "159941": "NASDAQ-100",
    "513300": "NASDAQ-100",
    "513110": "NASDAQ-100",
    "513500": "S&P 500",
    "159612": "S&P 500",
    "513650": "S&P 500",
    "159655": "S&P 500",
}
EXPECTED_INDEX_TEXT = {
    "NASDAQ-100": ("纳斯达克100", "NASDAQ-100"),
    "S&P 500": ("标准普尔500", "标普500", "S&P 500"),
}


def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def dump_json(path: Path, payload: Any) -> None:
    path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )


def is_index_match(value: object, family: str) -> bool:
    text = str(value or "").upper().replace(" ", "")
    return any(item.upper().replace(" ", "") in text for item in EXPECTED_INDEX_TEXT[family])


def audit_dates(rows: list[dict[str, object]]) -> dict[str, object]:
    dates = [str(row.get("date")) for row in rows]
    parsed = [date.fromisoformat(value) for value in dates]
    return {
        "row_count": len(rows),
        "strictly_increasing": all(a < b for a, b in zip(parsed, parsed[1:])),
        "duplicate_count": len(dates) - len(set(dates)),
        "future_date_count": sum(item > AS_OF for item in parsed),
        "first_date": dates[0] if dates else None,
        "last_date": dates[-1] if dates else None,
    }


def audit_ohlcv(rows: list[dict[str, object]]) -> dict[str, object]:
    negative = 0
    zero_close = 0
    invalid_range = 0
    extreme_daily_moves: list[dict[str, object]] = []
    previous = None
    for row in rows:
        numeric = [row.get(key) for key in ("open", "close", "high", "low", "volume_shares", "amount_cny")]
        if any(value is not None and float(value) < 0 for value in numeric):
            negative += 1
        close = float(row["close"])
        if close == 0:
            zero_close += 1
        if float(row["high"]) < max(float(row["open"]), close) or float(row["low"]) > min(float(row["open"]), close):
            invalid_range += 1
        if previous and previous > 0:
            move = close / previous - 1
            if abs(move) > 0.35:
                extreme_daily_moves.append({"date": row["date"], "return": move})
        previous = close
    return {
        "negative_numeric_rows": negative,
        "zero_close_rows": zero_close,
        "invalid_ohlc_range_rows": invalid_range,
        "extreme_adjusted_daily_moves_over_35pct": extreme_daily_moves,
    }


def nav_unit_discontinuities(
    unadjusted: list[dict[str, object]], nav: list[dict[str, object]]
) -> list[dict[str, object]]:
    prices = {str(row["date"]): float(row["close"]) for row in unadjusted}
    navs = {str(row["date"]): float(row["nav"]) for row in nav if row.get("nav")}
    observations = []
    previous_gap = None
    for day in sorted(set(prices) & set(navs)):
        gap = prices[day] / navs[day] - 1
        abrupt_change = previous_gap is not None and abs(gap - previous_gap) > 0.30
        if abs(gap) > 0.50 or abrupt_change:
            observations.append(
                {
                    "date": day,
                    "same_label_close_nav_gap": gap,
                    "abrupt_change_over_30pct": abrupt_change,
                }
            )
        previous_gap = gap
    return observations[:20]


def official_size_cny(record: dict[str, object], current_price: float) -> float | None:
    official = record.get("official_sse")
    if not isinstance(official, dict) or not isinstance(official.get("scale"), dict):
        return None
    raw = official["scale"].get("TOT_VOL")
    try:
        return float(raw) * 10_000 * current_price
    except (TypeError, ValueError):
        return None


def build_report() -> tuple[dict[str, object], dict[str, object]]:
    lock = verify()
    if lock["passed"] is not True:
        raise RuntimeError(f"research lock failed: {lock['errors']}")

    registry = load_json(ROOT / "CANDIDATE_REGISTRY.json")
    evidence = load_json(SNAPSHOT_DIR / "carrier_evidence.json")
    benchmark = load_json(SNAPSHOT_DIR / "benchmark_evidence.json")
    histories = load_json(PRIVATE_DIR / "carrier_history.json")
    registry_by_code = {item["code"]: item for item in registry["candidates"]}
    records_by_code = {item["code"]: item for item in evidence["records"]}

    candidates = []
    for code, family in INDEX_FAMILY.items():
        record = records_by_code.get(code)
        history = histories.get(code)
        registry_item = registry_by_code[code]
        if record is None or history is None:
            candidates.append(
                {
                    "code": code,
                    "index_family": family,
                    "data_present": False,
                    "price_only_research_eligible": False,
                    "current_buy_eligible": False,
                    "fail_reasons": ["carrier evidence or private history missing"],
                }
            )
            continue

        adjusted = history["adjusted_prices"]
        unadjusted = history["unadjusted_prices"]
        nav = history["nav"]
        official = record.get("official_sse")
        official_overview = official.get("overview") if official else None
        official_product = official.get("latest_product_summary") if official else None
        official_identity = bool(
            official_overview
            and str(official_overview.get("fundCode")) == code
            and is_index_match(official_overview.get("INDEX_NAME"), family)
        )
        official_fee_evidence = bool(
            official_product
            and official_product.get("raw", {}).get("sha256")
            and official_product.get("keyword_evidence", {}).get("管理费率")
        )
        third_party_index_match = is_index_match(record["basic"].get("tracking_index"), family)
        total_fee_rate = float(record["basic"].get("management_fee_rate") or 0) + float(
            record["basic"].get("custody_fee_rate") or 0
        )
        market_cap = float(registry_item["current_market_cap_cny"])
        official_market_cap = official_size_cny(record, float(registry_item["current_price_cny"]))
        amount20 = float(record["market"].get("average_amount_20d_cny") or 0)
        date_audit = audit_dates(adjusted)
        raw_date_audit = audit_dates(unadjusted)
        nav_date_audit = audit_dates(nav)
        ohlcv = audit_ohlcv(adjusted)
        discontinuities = nav_unit_discontinuities(unadjusted, nav)

        fail_reasons = []
        if not official_identity:
            fail_reasons.append("official exchange identity/index evidence pending")
        if not official_fee_evidence:
            fail_reasons.append("official product fee evidence pending")
        if market_cap < 500_000_000:
            fail_reasons.append("fund size below CNY 500 million")
        if amount20 < 20_000_000:
            fail_reasons.append("20-day average amount below CNY 20 million")
        if not third_party_index_match:
            fail_reasons.append("third-party tracking index mismatch")
        if date_audit["row_count"] < 252 or not date_audit["strictly_increasing"]:
            fail_reasons.append("adjusted price history is insufficient or unordered")
        if ohlcv["negative_numeric_rows"] or ohlcv["invalid_ohlc_range_rows"]:
            fail_reasons.append("invalid adjusted OHLCV rows")

        price_only_eligible = not fail_reasons
        premium_warning_count = int(official.get("premium_warning_count_since_2025") or 0) if official else None
        candidates.append(
            {
                "code": code,
                "exchange": registry_item["exchange"],
                "name": record["basic"].get("fund_short_name") or registry_item["name"],
                "index_family": family,
                "official_identity_verified": official_identity,
                "official_fee_evidence_verified": official_fee_evidence,
                "third_party_index_match": third_party_index_match,
                "management_fee_rate": record["basic"].get("management_fee_rate"),
                "custody_fee_rate": record["basic"].get("custody_fee_rate"),
                "management_plus_custody_rate": total_fee_rate,
                "current_market_cap_cny": market_cap,
                "official_share_count_implied_market_cap_cny": official_market_cap,
                "average_amount_20d_cny": amount20,
                "premium_warning_count_since_2025": premium_warning_count,
                "adjusted_price": date_audit,
                "unadjusted_price": raw_date_audit,
                "nav": nav_date_audit,
                "adjusted_unadjusted_date_match": set(row["date"] for row in adjusted)
                == set(row["date"] for row in unadjusted),
                "ohlcv": ohlcv,
                "same_label_nav_unit_discontinuities": discontinuities,
                "exact_time_aligned_iopv_coverage": 0.0,
                "same_label_close_nav_is_intraday_premium": False,
                "price_only_research_eligible": price_only_eligible,
                "current_buy_eligible": False,
                "fail_reasons": fail_reasons
                + ["exact time-aligned IOPV is unavailable; 2% buy gate cannot be evaluated"],
            }
        )

    eligible = [item for item in candidates if item["price_only_research_eligible"]]
    selections: dict[str, object] = {}
    for family in ("NASDAQ-100", "S&P 500"):
        pool = [item for item in eligible if item["index_family"] == family]
        pool.sort(
            key=lambda item: (
                item["management_plus_custody_rate"],
                -item["average_amount_20d_cny"],
                item["premium_warning_count_since_2025"] or 10**9,
                item["adjusted_price"]["first_date"],
            )
        )
        selected = pool[0] if pool else None
        selections[family] = {
            "selected_code_for_price_only_research": selected["code"] if selected else None,
            "selection_basis": [
                "management plus custody fee",
                "20-day average trading amount",
                "official premium-warning count",
                "earlier listing date",
            ],
            "eligible_codes_in_frozen_order": [item["code"] for item in pool],
            "current_buy_eligible": False,
            "current_buy_blocker": "no exact time-aligned IOPV; official premium warnings are active",
        }

    selected_codes = [
        selections[family]["selected_code_for_price_only_research"]
        for family in ("S&P 500", "NASDAQ-100")
    ]
    price_only_authorized = all(selected_codes) and all(
        next(item for item in candidates if item["code"] == code)["price_only_research_eligible"]
        for code in selected_codes
    )
    report = {
        "schema_version": "1.0",
        "generated_at": datetime.now().astimezone().isoformat(),
        "as_of": AS_OF.isoformat(),
        "research_lock": lock,
        "coverage": {
            "candidate_count": len(candidates),
            "official_exchange_identity_count": sum(item["official_identity_verified"] for item in candidates),
            "official_fee_evidence_count": sum(item["official_fee_evidence_verified"] for item in candidates),
            "adjusted_price_history_count": sum(item["adjusted_price"]["row_count"] > 0 for item in candidates),
            "nav_history_count": sum(item["nav"]["row_count"] > 0 for item in candidates),
            "exact_time_aligned_iopv_count": 0,
            "benchmark_symbol_count": benchmark["successful_symbol_count"],
            "shenzhen_official_verification_pending_codes": [
                item["code"] for item in candidates if item["exchange"] == "XSHE"
            ],
        },
        "candidates": candidates,
        "quality_gate": {
            "status": "partial_price_only",
            "historical_price_only_research_authorized": bool(price_only_authorized),
            "historical_premium_aware_research_authorized": False,
            "forward_observation_authorized": False,
            "real_money_allowed": False,
            "limitations": [
                "same-label QDII close/NAV gaps are not intraday premiums",
                "exact historical IOPV coverage is zero",
                "Shenzhen official identity and product evidence remains pending",
                "NAV unit/share-conversion discontinuities make raw historical close/NAV maxima unreliable",
                "Yahoo benchmark data is a third-party comparator, not an official index total-return source",
            ],
        },
        "credentials_saved": False,
    }
    selection = {
        "schema_version": "1.0",
        "generated_at": report["generated_at"],
        "selection_was_not_based_on_historical_return": True,
        "selections": selections,
        "historical_price_only_research_authorized": bool(price_only_authorized),
        "historical_premium_aware_research_authorized": False,
        "current_policy_action": "cash",
        "current_policy_reason": "the frozen 2% premium gate cannot be measured with time-aligned IOPV",
        "forward_observation_authorized": False,
        "real_money_allowed": False,
    }
    return report, selection


def render_markdown(report: dict[str, object], selection: dict[str, object]) -> tuple[str, str]:
    coverage = report["coverage"]
    lines = [
        "# 跨境ETF数据质量报告",
        "",
        f"生成时间：{report['generated_at']}。研究锁校验：通过。",
        "",
        "## 结论",
        "",
        "八只候选都有场内价格与净值历史，但只有五只上交所基金取得交易所身份和官方产品资料证据；三只深交所基金仍待官方核验。最关键的历史逐时 IOPV 覆盖为 0，因此不能把同日收盘价/净值差当成可交易溢价，也不能执行冻结的 2% 买入门槛。",
        "",
        f"- 官方身份覆盖：{coverage['official_exchange_identity_count']}/{coverage['candidate_count']}。",
        f"- 官方费率覆盖：{coverage['official_fee_evidence_count']}/{coverage['candidate_count']}。",
        f"- 调整价格覆盖：{coverage['adjusted_price_history_count']}/{coverage['candidate_count']}。",
        f"- 净值覆盖：{coverage['nav_history_count']}/{coverage['candidate_count']}。",
        f"- 精确逐时IOPV覆盖：{coverage['exact_time_aligned_iopv_count']}/{coverage['candidate_count']}。",
        "",
        "## 候选审计",
        "",
        "| 代码 | 指数 | 官方资料 | 费率(管+托) | 20日成交额 | 最早价格 | 溢价提示 | 纯价格研究 | 当前可买 |",
        "|---|---|---:|---:|---:|---|---:|---:|---:|",
    ]
    for item in report["candidates"]:
        lines.append(
            f"| {item['code']} | {item['index_family']} | {'是' if item['official_identity_verified'] and item['official_fee_evidence_verified'] else '否'} | {item['management_plus_custody_rate']:.2%} | {item['average_amount_20d_cny']/10_000:.0f}万元 | {item['adjusted_price']['first_date']} | {item['premium_warning_count_since_2025'] if item['premium_warning_count_since_2025'] is not None else '待核'} | {'是' if item['price_only_research_eligible'] else '否'} | 否 |"
        )
    lines += [
        "",
        "## 失败关闭项",
        "",
        "- 513100、159941、513500 的历史同标签收盘/净值出现份额折算或单位断点，未经归一化不得解释为真实溢价。",
        "- QDII 净值受海外收盘时点、汇率和披露滞后影响，同一日期标签不代表同一估值时刻。",
        "- 官方溢价风险公告是风险证据，不是精确溢价数值替代品。",
        "- 当前只授权有限纯场内价格回顾；不授权溢价择时、未来模拟买入或真钱交易。",
    ]

    selection_lines = [
        "# 跨境ETF载体选择",
        "",
        "选择发生在策略收益计算之前，只使用冻结协议中的费率、流动性、溢价风险记录和上市时间顺序。",
        "",
        "| 指数 | 纯价格研究载体 | 主要依据 | 当前动作 |",
        "|---|---|---|---|",
    ]
    for family in ("S&P 500", "NASDAQ-100"):
        item = selection["selections"][family]
        selection_lines.append(
            f"| {family} | {item['selected_code_for_price_only_research']} | 管理+托管费率优先，其次20日成交额 | 现金 |"
        )
    selection_lines += [
        "",
        "513650 因 0.75% 管理+托管费低于 513500 的 0.80% 而成为标普500研究载体；513100 与 513300 同为 0.80%，513100 的20日成交额更高，成为纳指100研究载体。这个选择没有使用谁的历史收益更高。",
        "",
        "严格策略当前仍持有现金：没有逐时 IOPV 就不能证明溢价低于 2%，而且两只载体均有大量官方溢价风险提示。后续收益数字只能作为‘假设忽略溢价门禁’的诊断，不是购买建议。",
    ]
    return "\n".join(lines) + "\n", "\n".join(selection_lines) + "\n"


def run() -> tuple[dict[str, object], dict[str, object]]:
    report, selection = build_report()
    dump_json(OUTPUT_JSON, report)
    dump_json(SELECTION_JSON, selection)
    quality_md, selection_md = render_markdown(report, selection)
    OUTPUT_MD.write_text(quality_md, encoding="utf-8")
    SELECTION_MD.write_text(selection_md, encoding="utf-8")
    return report, selection


if __name__ == "__main__":
    quality, selected = run()
    print(
        json.dumps(
            {
                "status": quality["quality_gate"]["status"],
                "price_only_authorized": quality["quality_gate"]["historical_price_only_research_authorized"],
                "premium_aware_authorized": quality["quality_gate"]["historical_premium_aware_research_authorized"],
                "selected": {
                    family: item["selected_code_for_price_only_research"]
                    for family, item in selected["selections"].items()
                },
                "real_money_allowed": False,
            },
            ensure_ascii=False,
        )
    )
