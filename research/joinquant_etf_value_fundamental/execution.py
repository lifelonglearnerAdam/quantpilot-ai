from __future__ import annotations

from dataclasses import dataclass
from math import floor


@dataclass(frozen=True)
class PlannedBuy:
    code: str
    target_weight: float
    shares: int
    raw_price: float
    fill_price: float
    notional: float
    commission: float
    slippage_cost: float


@dataclass(frozen=True)
class InitialAllocation:
    orders: tuple[PlannedBuy, ...]
    ending_cash: float
    idle_cash_percent: float
    unavailable: tuple[str, ...]


def plan_initial_allocation(
    capital: float,
    target_weights: dict[str, float],
    prices: dict[str, float],
    lot_size: int = 100,
    commission_rate: float = 0.0003,
    minimum_commission: float = 5.0,
    slippage_rate: float = 0.001,
) -> InitialAllocation:
    if capital <= 0 or sum(target_weights.values()) > 1 + 1e-9:
        raise ValueError("invalid capital or target weights")
    orders: list[PlannedBuy] = []
    unavailable: list[str] = []
    cash = capital
    for code, weight in sorted(target_weights.items()):
        if code == "CASH" or weight <= 0:
            continue
        price = prices.get(code)
        if price is None or price <= 0:
            unavailable.append(f"{code}: invalid price")
            continue
        fill = price * (1 + slippage_rate)
        budget = min(cash, capital * weight)
        lots = floor(budget / (fill * lot_size))
        selected: PlannedBuy | None = None
        while lots > 0:
            shares = lots * lot_size
            notional = fill * shares
            commission = max(minimum_commission, notional * commission_rate)
            total = notional + commission
            if total <= budget and total <= cash:
                selected = PlannedBuy(
                    code=code,
                    target_weight=weight,
                    shares=shares,
                    raw_price=price,
                    fill_price=fill,
                    notional=notional,
                    commission=commission,
                    slippage_cost=price * shares * slippage_rate,
                )
                break
            lots -= 1
        if selected is None:
            unavailable.append(f"{code}: capital below one lot plus minimum commission")
            continue
        orders.append(selected)
        cash -= selected.notional + selected.commission
    return InitialAllocation(
        orders=tuple(orders),
        ending_cash=cash,
        idle_cash_percent=cash / capital * 100,
        unavailable=tuple(unavailable),
    )
