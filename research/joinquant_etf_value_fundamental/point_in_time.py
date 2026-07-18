from __future__ import annotations

from collections.abc import Iterable, Sequence
from datetime import date

from models import ConstituentWeight, FundamentalObservation


class PointInTimeDataError(ValueError):
    pass


def next_trading_day(announcement_date: date, trading_days: Sequence[date], extra_delay_days: int = 0) -> date:
    later = [day for day in trading_days if day > announcement_date]
    if len(later) <= extra_delay_days:
        raise PointInTimeDataError("no trading day available after announcement")
    return later[extra_delay_days]


def fundamentals_known_on(
    observations: Iterable[FundamentalObservation],
    signal_date: date,
) -> dict[str, FundamentalObservation]:
    eligible = [item for item in observations if item.available_date <= signal_date]
    selected: dict[str, FundamentalObservation] = {}
    for item in eligible:
        current = selected.get(item.code)
        key = (item.report_period, item.available_date, item.revision)
        current_key = (current.report_period, current.available_date, current.revision) if current else None
        if current_key is None or key > current_key:
            selected[item.code] = item
    return selected


def constituents_known_on(
    observations: Iterable[ConstituentWeight],
    index_code: str,
    signal_date: date,
) -> list[ConstituentWeight]:
    eligible = [item for item in observations if item.index_code == index_code and item.effective_date <= signal_date]
    if not eligible:
        return []
    effective = max(item.effective_date for item in eligible)
    selected = [item for item in eligible if item.effective_date == effective]
    codes = [item.constituent_code for item in selected]
    if len(codes) != len(set(codes)):
        raise PointInTimeDataError("duplicate constituent in effective snapshot")
    total = sum(item.weight for item in selected)
    if not 0.995 <= total <= 1.005:
        raise PointInTimeDataError(f"constituent weights sum to {total:.6f}, expected 1")
    return selected
