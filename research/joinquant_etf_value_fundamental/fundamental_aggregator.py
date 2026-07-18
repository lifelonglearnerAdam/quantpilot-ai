from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import date
from statistics import mean
from typing import Iterable, Mapping

from models import ConstituentWeight, FundamentalObservation, IndustryAccounting


MIN_COVERAGE = 0.80


def weighted_median(values: Iterable[tuple[float, float]]) -> float | None:
    rows = sorted((value, weight) for value, weight in values if weight > 0)
    if not rows:
        return None
    total = sum(weight for _, weight in rows)
    cumulative = 0.0
    for value, weight in rows:
        cumulative += weight
        if cumulative >= total / 2:
            return float(value)
    return float(rows[-1][0])


def _scaled(item: FundamentalObservation, name: str) -> float | None:
    value = item.metrics.get(name)
    return None if value is None else float(value) * item.unit_scale


def constituent_pillars(item: FundamentalObservation) -> dict[str, dict[str, float]]:
    net_profit = _scaled(item, "net_profit_parent")
    equity = _scaled(item, "equity_parent")
    cash_flow = _scaled(item, "operating_cash_flow")
    market_cap = item.metrics.get("market_cap_cny")
    assets = _scaled(item, "total_assets")
    liabilities = _scaled(item, "total_liabilities")
    ebit = _scaled(item, "ebit")
    interest = _scaled(item, "interest_expense")

    value: dict[str, float] = {}
    if net_profit is not None and net_profit > 0 and market_cap and market_cap > 0:
        value["earnings_yield"] = net_profit / market_cap
    if equity is not None and equity > 0 and market_cap and market_cap > 0:
        value["book_to_price"] = equity / market_cap

    quality: dict[str, float] = {}
    if net_profit is not None and equity is not None and equity > 0:
        quality["roe"] = net_profit / equity
    if net_profit is not None and net_profit > 0 and cash_flow is not None:
        quality["cash_to_profit"] = cash_flow / net_profit

    safety: dict[str, float] = {}
    if item.industry_accounting == IndustryAccounting.INDUSTRIAL:
        if assets is not None and liabilities is not None and assets > 0:
            safety["equity_ratio"] = 1 - liabilities / assets
        if ebit is not None and interest is not None and interest > 0:
            safety["interest_coverage"] = ebit / interest
    else:
        capital = item.metrics.get("capital_adequacy_ratio")
        solvency = item.metrics.get("solvency_ratio")
        net_capital = item.metrics.get("net_capital_risk_coverage")
        if capital is not None:
            safety["capital_adequacy_ratio"] = float(capital)
        if solvency is not None:
            safety["solvency_ratio"] = float(solvency)
        if net_capital is not None:
            safety["net_capital_risk_coverage"] = float(net_capital)

    stability: dict[str, float] = {}
    positive_ratio = item.metrics.get("positive_profit_year_ratio")
    stable_cash = item.metrics.get("profit_cash_stability")
    if positive_ratio is not None:
        stability["positive_profit_year_ratio"] = float(positive_ratio)
    if stable_cash is not None:
        stability["profit_cash_stability"] = float(stable_cash)

    return {"value": value, "quality": quality, "safety": safety, "stability": stability}


@dataclass(frozen=True)
class ETFFundamentalSnapshot:
    etf_code: str
    index_code: str
    as_of: date
    coverage_weight: float
    positive_profit_weight: float
    positive_operating_cash_weight: float
    top_ten_weight: float
    largest_industry_weight: float
    pillar_raw: Mapping[str, Mapping[str, float | None]]
    pillar_scores: Mapping[str, float]
    overall_score: float | None
    eligible: bool
    missing_codes: tuple[str, ...]


def aggregate_etf(
    etf_code: str,
    index_code: str,
    as_of: date,
    constituents: Iterable[ConstituentWeight],
    observations: Mapping[str, FundamentalObservation],
) -> ETFFundamentalSnapshot:
    weights = list(constituents)
    metric_values: dict[str, dict[str, list[tuple[float, float]]]] = {
        name: {} for name in ("value", "quality", "safety", "stability")
    }
    coverage = positive_profit = positive_cash = 0.0
    missing: list[str] = []
    industry_weights: dict[str, float] = {}
    for row in weights:
        item = observations.get(row.constituent_code)
        if (
            item is None
            or item.available_date > as_of
            or item.currency != "CNY"
            or item.statement_scope != "consolidated"
            or item.unit_scale <= 0
        ):
            missing.append(row.constituent_code)
            continue
        pillars = constituent_pillars(item)
        if sum(bool(values) for values in pillars.values()) < 3:
            missing.append(row.constituent_code)
            continue
        coverage += row.weight
        if (_scaled(item, "net_profit_parent") or 0) > 0:
            positive_profit += row.weight
        if (_scaled(item, "operating_cash_flow") or 0) > 0:
            positive_cash += row.weight
        industry = item.industry_code or item.industry_accounting.value
        industry_weights[industry] = industry_weights.get(industry, 0) + row.weight
        for pillar, values in pillars.items():
            for name, value in values.items():
                metric_values[pillar].setdefault(name, []).append((value, row.weight))

    pillar_raw = {
        pillar: {name: weighted_median(values) for name, values in metrics.items()}
        for pillar, metrics in metric_values.items()
    }
    usable_pillars = sum(any(value is not None for value in values.values()) for values in pillar_raw.values())
    return ETFFundamentalSnapshot(
        etf_code=etf_code,
        index_code=index_code,
        as_of=as_of,
        coverage_weight=coverage,
        positive_profit_weight=positive_profit,
        positive_operating_cash_weight=positive_cash,
        top_ten_weight=sum(sorted((row.weight for row in weights), reverse=True)[:10]),
        largest_industry_weight=max(industry_weights.values(), default=0),
        pillar_raw=pillar_raw,
        pillar_scores={},
        overall_score=None,
        eligible=coverage >= MIN_COVERAGE and usable_pillars >= 3,
        missing_codes=tuple(sorted(missing)),
    )


def score_cross_section(snapshots: Iterable[ETFFundamentalSnapshot]) -> list[ETFFundamentalSnapshot]:
    rows = list(snapshots)
    eligible = [item for item in rows if item.eligible]
    pillar_scores: dict[str, dict[str, float]] = {item.etf_code: {} for item in eligible}
    for pillar in ("value", "quality", "safety", "stability"):
        metrics = sorted({name for item in eligible for name in item.pillar_raw.get(pillar, {})})
        metric_ranks: dict[str, list[float]] = {item.etf_code: [] for item in eligible}
        for metric in metrics:
            values = [
                (item.etf_code, item.pillar_raw.get(pillar, {}).get(metric))
                for item in eligible
            ]
            present = sorted((float(value), code) for code, value in values if value is not None)
            if not present:
                continue
            denominator = max(1, len(present) - 1)
            for rank, (_, code) in enumerate(present):
                metric_ranks[code].append(rank / denominator if len(present) > 1 else 0.5)
        for code, ranks in metric_ranks.items():
            if ranks:
                pillar_scores[code][pillar] = mean(ranks)
    result = []
    for item in rows:
        scores = pillar_scores.get(item.etf_code, {})
        result.append(replace(
            item,
            pillar_scores=scores,
            overall_score=mean(scores.values()) if len(scores) >= 3 else None,
        ))
    return result
