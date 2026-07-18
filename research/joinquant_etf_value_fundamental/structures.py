from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable

from fundamental_aggregator import ETFFundamentalSnapshot, score_cross_section


CASH = "CASH"
GOLD = "518880"


@dataclass(frozen=True)
class TrendSignal:
    code: str
    above_200d_average: bool
    momentum_252d: float | None


@dataclass(frozen=True)
class AllocationDecision:
    structure: str
    weights: dict[str, float]
    reason: str


def _normalize(weights: dict[str, float]) -> dict[str, float]:
    total = sum(weights.values())
    if total > 1 + 1e-9:
        raise ValueError("target weights exceed 100%")
    weights[CASH] = weights.get(CASH, 0) + 1 - total
    return {code: weight for code, weight in weights.items() if weight > 1e-12}


def decide_f1(snapshots: Iterable[ETFFundamentalSnapshot], trends: dict[str, TrendSignal]) -> AllocationDecision:
    candidates = [
        item for item in snapshots
        if item.eligible
        and trends.get(item.etf_code) is not None
        and trends[item.etf_code].above_200d_average
        and trends[item.etf_code].momentum_252d is not None
    ]
    if not candidates:
        return AllocationDecision("F1", {CASH: 1.0}, "基本面覆盖或趋势不合格，失败关闭为现金")
    selected = max(candidates, key=lambda item: trends[item.etf_code].momentum_252d)
    return AllocationDecision("F1", {selected.etf_code: 1.0}, "基本面资格过滤后选择252日动量最高者")


def decide_f2(snapshots: Iterable[ETFFundamentalSnapshot], trends: dict[str, TrendSignal]) -> AllocationDecision:
    scored = score_cross_section(snapshots)
    candidates = [item for item in scored if item.overall_score is not None]
    if not candidates:
        return AllocationDecision("F2", {CASH: 1.0}, "基本面覆盖不足，失败关闭为现金")
    selected = max(candidates, key=lambda item: item.overall_score)
    trend = trends.get(selected.etf_code)
    if trend is None or not trend.above_200d_average:
        return AllocationDecision("F2", {CASH: 1.0}, "基本面第一名未通过200日趋势开关")
    return AllocationDecision("F2", {selected.etf_code: 1.0}, "四支柱等权稳健排名第一且趋势合格")


def decide_f3(
    snapshots: Iterable[ETFFundamentalSnapshot],
    trends: dict[str, TrendSignal],
) -> AllocationDecision:
    equity = decide_f2(snapshots, trends)
    weights: dict[str, float] = {}
    equity_codes = [code for code in equity.weights if code != CASH]
    if equity_codes:
        weights[equity_codes[0]] = 0.50
    gold_trend = trends.get(GOLD)
    if gold_trend is not None and gold_trend.above_200d_average:
        weights[GOLD] = 0.25
    return AllocationDecision("F3", _normalize(weights), "50%权益袖套、25%黄金、其余现金；弱趋势袖套转现金")


def needs_rebalance(
    current_weights: dict[str, float],
    target_weights: dict[str, float],
    band: float = 0.10,
) -> bool:
    codes = set(current_weights) | set(target_weights)
    return any(abs(current_weights.get(code, 0) - target_weights.get(code, 0)) >= band for code in codes)
