from __future__ import annotations

from collections import Counter
from datetime import date
from typing import Iterable

from models import (
    AuditReport,
    ConstituentWeight,
    FundamentalObservation,
    IndustryAccounting,
    PriceBar,
    SecurityIdentity,
    Severity,
)


def audit_identity_map(identities: Iterable[SecurityIdentity]) -> AuditReport:
    report = AuditReport()
    rows = list(identities)
    counts = Counter((item.code, item.exchange, item.effective_from) for item in rows)
    for key, count in counts.items():
        if count > 1:
            report.add("identity_unique", Severity.CRITICAL, "duplicate security identity", str(key))
    for item in rows:
        if item.effective_to is not None and item.effective_to < item.effective_from:
            report.add("identity_dates", Severity.CRITICAL, "effective_to precedes effective_from", item.code)
        if item.asset_type.value == "equity_etf" and not item.tracking_index:
            report.add("tracking_index", Severity.CRITICAL, "equity ETF lacks tracking index", item.code)
    return report


def audit_prices(bars: Iterable[PriceBar], as_of: date) -> AuditReport:
    report = AuditReport()
    rows = list(bars)
    keys = [(item.code, item.trading_date) for item in rows]
    if len(keys) != len(set(keys)):
        report.add("price_unique", Severity.CRITICAL, "duplicate code/date rows")
    for previous, current in zip(rows, rows[1:]):
        if (current.code, current.trading_date) < (previous.code, previous.trading_date):
            report.add("price_order", Severity.CRITICAL, "rows are not monotonically ordered")
            break
    previous_close: dict[str, float] = {}
    for item in rows:
        key = f"{item.code}:{item.trading_date.isoformat()}"
        if item.trading_date > as_of:
            report.add("future_date", Severity.CRITICAL, "price row is after audit date", key)
        if item.trading_date.weekday() >= 5:
            report.add("non_trading_day", Severity.CRITICAL, "weekend price row", key)
        values = [item.open, item.high, item.low, item.close, item.volume]
        if any(value < 0 for value in values) or (item.amount is not None and item.amount < 0):
            report.add("negative_market_value", Severity.CRITICAL, "negative OHLCV or amount", key)
        if min(item.open, item.high, item.low, item.close) <= 0:
            report.add("non_positive_price", Severity.CRITICAL, "price is zero or negative", key)
        if item.high < max(item.open, item.close) or item.low > min(item.open, item.close) or item.high < item.low:
            report.add("ohlc_invariant", Severity.CRITICAL, "OHLC relationship is invalid", key)
        if item.volume == 0:
            report.add("zero_volume", Severity.WARNING, "zero volume requires suspension/listing review", key)
        prior = previous_close.get(item.code)
        if prior and abs(item.close / prior - 1) > 0.35:
            report.add("large_jump", Severity.WARNING, "absolute close jump exceeds 35%; inspect corporate action", key)
        previous_close[item.code] = item.close
    return report


def audit_constituents(rows: Iterable[ConstituentWeight]) -> AuditReport:
    report = AuditReport()
    grouped: dict[tuple[str, date], list[ConstituentWeight]] = {}
    for item in rows:
        grouped.setdefault((item.index_code, item.effective_date), []).append(item)
        if not 0 < item.weight <= 1:
            report.add("constituent_weight", Severity.CRITICAL, "weight must be in (0,1]", item.constituent_code)
    for key, group in grouped.items():
        codes = [item.constituent_code for item in group]
        if len(codes) != len(set(codes)):
            report.add("constituent_unique", Severity.CRITICAL, "duplicate constituent", str(key))
        total = sum(item.weight for item in group)
        if not 0.995 <= total <= 1.005:
            report.add("constituent_weight_sum", Severity.CRITICAL, f"weights sum to {total:.6f}", str(key))
    return report


def audit_fundamentals(rows: Iterable[FundamentalObservation]) -> AuditReport:
    report = AuditReport()
    observations = list(rows)
    keys = [(item.code, item.report_period, item.announcement_date, item.revision) for item in observations]
    if len(keys) != len(set(keys)):
        report.add("fundamental_unique", Severity.CRITICAL, "duplicate fundamental version")
    for item in observations:
        key = f"{item.code}:{item.report_period.isoformat()}:r{item.revision}"
        if item.report_period >= item.announcement_date:
            report.add("report_announcement_order", Severity.CRITICAL, "report period is not before announcement", key)
        if item.first_announcement_date > item.announcement_date:
            report.add("first_announcement", Severity.CRITICAL, "first announcement is after current announcement", key)
        if item.available_date <= item.announcement_date:
            report.add("availability_lag", Severity.CRITICAL, "available date must be after announcement", key)
        if item.currency != "CNY" or item.unit_scale <= 0:
            report.add("currency_unit", Severity.CRITICAL, "currency or unit scale is invalid", key)
        if item.statement_scope != "consolidated":
            report.add("statement_scope", Severity.CRITICAL, "non-consolidated statement cannot enter ETF aggregate", key)
        if item.revision > 0 and item.announcement_date == item.first_announcement_date:
            report.add("revision_identity", Severity.CRITICAL, "revision does not have a later announcement", key)
        net_profit = item.metrics.get("net_profit_parent")
        earnings_yield = item.metrics.get("earnings_yield")
        if net_profit is not None and net_profit <= 0 and earnings_yield is not None:
            report.add("negative_profit_value", Severity.CRITICAL, "negative-profit company received earnings-yield value", key)
        if item.industry_accounting != IndustryAccounting.INDUSTRIAL:
            forbidden = {"interest_bearing_debt_to_ebitda", "industrial_interest_coverage"}
            if forbidden.intersection(name for name, value in item.metrics.items() if value is not None):
                report.add("financial_industry_formula", Severity.CRITICAL, "industrial debt formula used for financial company", key)
    return report
