from __future__ import annotations

import math
import random
import statistics
from dataclasses import dataclass
from datetime import date
from typing import Iterable


LOT_SIZE = 100
COMMISSION_RATE = 0.0003
MIN_COMMISSION_CNY = 5.0
ONE_WAY_SLIPPAGE = 0.001
TRADING_DAYS_PER_YEAR = 252


@dataclass(frozen=True)
class CostModel:
    commission_rate: float = COMMISSION_RATE
    minimum_commission_cny: float = MIN_COMMISSION_CNY
    one_way_slippage: float = ONE_WAY_SLIPPAGE


@dataclass
class Trade:
    date: str
    code: str
    side: str
    shares: int
    reference_price: float
    execution_price: float
    gross_notional: float
    commission: float
    slippage_cost: float


def clean_series(rows: Iterable[dict[str, object]]) -> dict[str, dict[str, float]]:
    result: dict[str, dict[str, float]] = {}
    for row in rows:
        if row.get("date") is None or row.get("close") is None:
            continue
        result[str(row["date"])] = {
            "open": float(row.get("open") or row["close"]),
            "close": float(row["close"]),
            "amount_cny": float(row.get("amount_cny") or 0),
        }
    return result


def previous_date(dates: list[str], day: str) -> str | None:
    try:
        index = dates.index(day)
    except ValueError:
        return None
    return dates[index - 1] if index > 0 else None


def moving_average_signal(
    rows: dict[str, dict[str, float]], day: str, length: int
) -> bool:
    dates = sorted(rows)
    prior = previous_date(dates, day)
    if prior is None:
        return False
    index = dates.index(prior)
    if index + 1 < length:
        return False
    values = [rows[item]["close"] for item in dates[index - length + 1 : index + 1]]
    return rows[prior]["close"] > sum(values) / length


def fee_for(notional: float, cost: CostModel) -> float:
    return max(cost.minimum_commission_cny, notional * cost.commission_rate)


def _shares_for_buy(cash: float, target_value: float, price: float, cost: CostModel) -> int:
    if cash <= 0 or target_value <= 0:
        return 0
    max_shares = int(target_value / (price * (1 + cost.one_way_slippage)) // LOT_SIZE * LOT_SIZE)
    while max_shares >= LOT_SIZE:
        gross = max_shares * price * (1 + cost.one_way_slippage)
        if gross + fee_for(gross, cost) <= cash + 1e-9:
            return max_shares
        max_shares -= LOT_SIZE
    return 0


def _shares_for_sell(current: int, target_value: float, price: float) -> int:
    desired = int(target_value / price // LOT_SIZE * LOT_SIZE)
    return max(0, min(current, desired))


def rebalance(
    date_value: str,
    cash: float,
    holdings: dict[str, int],
    target_weights: dict[str, float],
    opens: dict[str, float],
    closes: dict[str, float],
    cost: CostModel,
) -> tuple[float, dict[str, int], list[Trade]]:
    total_before = cash + sum(holdings.get(code, 0) * closes[code] for code in holdings if code in closes)
    if total_before <= 0:
        return cash, holdings, []
    trades: list[Trade] = []
    all_codes = sorted(set(holdings) | set(target_weights))
    targets = {code: total_before * float(target_weights.get(code, 0)) for code in all_codes}

    # Sells first: a small account must release cash before it can buy another sleeve.
    for code in all_codes:
        if code not in opens or code not in closes:
            continue
        current = int(holdings.get(code, 0))
        keep = _shares_for_sell(current, targets[code], opens[code])
        shares = max(0, current - keep)
        if shares == 0:
            continue
        reference = opens[code]
        execution = reference * (1 - cost.one_way_slippage)
        gross = shares * execution
        commission = fee_for(gross, cost)
        cash += gross - commission
        holdings[code] = current - shares
        trades.append(
            Trade(date_value, code, "sell", shares, reference, execution, gross, commission, shares * reference - gross)
        )

    # Then buy the requested target, in code order for deterministic results.
    for code in all_codes:
        if code not in opens or code not in closes:
            continue
        reference = opens[code]
        execution = reference * (1 + cost.one_way_slippage)
        current = int(holdings.get(code, 0))
        current_value = current * execution
        needed_value = max(0.0, targets[code] - current_value)
        shares = _shares_for_buy(cash, needed_value, reference, cost)
        if shares == 0:
            continue
        gross = shares * execution
        commission = fee_for(gross, cost)
        cash -= gross + commission
        holdings[code] = current + shares
        trades.append(
            Trade(date_value, code, "buy", shares, reference, execution, gross, commission, gross - shares * reference)
        )
    return cash, holdings, trades


def _month_key(day: str) -> str:
    return day[:7]


def target_for(
    strategy: str,
    day: str,
    previous_day: str | None,
    asset_rows: dict[str, dict[str, dict[str, float]]],
    codes: tuple[str, str],
    moving_average_days: int,
) -> dict[str, float]:
    sp500, nasdaq = codes
    if strategy == "X1":
        return {sp500: 1.0, nasdaq: 0.0}
    if strategy == "X2":
        return {sp500: 0.5, nasdaq: 0.5}
    if strategy != "X3":
        raise ValueError(f"unknown frozen strategy: {strategy}")
    target: dict[str, float] = {}
    for code in codes:
        target[code] = 0.5 if previous_day and moving_average_signal(asset_rows[code], day, moving_average_days) else 0.0
    return target


def run_strategy(
    strategy: str,
    asset_rows: dict[str, dict[str, dict[str, float]]],
    codes: tuple[str, str],
    *,
    start_date: str | None = None,
    end_date: str | None = None,
    initial_capital: float = 10_000.0,
    cost: CostModel = CostModel(),
    moving_average_days: int = 200,
    delay_days: int = 0,
) -> dict[str, object]:
    common = sorted(set(asset_rows[codes[0]]) & set(asset_rows[codes[1]]))
    if start_date:
        common = [day for day in common if day >= start_date]
    if end_date:
        common = [day for day in common if day <= end_date]
    if not common:
        return {"strategy": strategy, "dates": [], "equity": [], "trades": [], "initial_capital": initial_capital}
    # A delayed execution means the signal/rebalance observed on a scheduled day is executed later.
    schedule = []
    last_month = None
    for index, day in enumerate(common):
        month = _month_key(day)
        if strategy == "X1" and index == 0:
            execute_index = index
            schedule.append((execute_index, index))
        elif strategy != "X1" and (index == 0 or month != last_month):
            execute_index = min(index + delay_days, len(common) - 1)
            schedule.append((execute_index, index))
        last_month = month
    schedule_by_execution = {execution: signal_index for execution, signal_index in schedule}

    cash = float(initial_capital)
    holdings = {codes[0]: 0, codes[1]: 0}
    trades: list[Trade] = []
    equity: list[dict[str, object]] = []
    idle_cash_values: list[float] = []
    for index, day in enumerate(common):
        closes = {code: asset_rows[code][day]["close"] for code in codes}
        if index in schedule_by_execution:
            signal_index = schedule_by_execution[index]
            signal_day = common[signal_index]
            previous = common[signal_index - 1] if signal_index > 0 else None
            target = target_for(strategy, signal_day, previous, asset_rows, codes, moving_average_days)
            if strategy in ("X2", "X3") and index > 0:
                total = cash + sum(holdings[code] * closes[code] for code in codes)
                current_weights = {
                    code: holdings[code] * closes[code] / total if total else 0.0 for code in codes
                }
                if all(abs(current_weights[code] - target.get(code, 0.0)) <= 0.10 for code in codes):
                    target = {code: current_weights[code] for code in codes}
            opens = {code: asset_rows[code][day]["open"] for code in codes}
            cash, holdings, day_trades = rebalance(day, cash, holdings, target, opens, closes, cost)
            trades.extend(day_trades)
        value = cash + sum(holdings[code] * closes[code] for code in codes)
        idle_cash_values.append(cash)
        equity.append(
            {
                "date": day,
                "equity": value,
                "cash": cash,
                "holdings": dict(holdings),
            }
        )
    return {
        "strategy": strategy,
        "dates": common,
        "equity": equity,
        "trades": [trade.__dict__ for trade in trades],
        "initial_capital": initial_capital,
        "idle_cash_average_cny": sum(idle_cash_values) / len(idle_cash_values),
        "total_commission_cny": sum(item.commission for item in trades),
        "total_slippage_cost_cny": sum(item.slippage_cost for item in trades),
        "turnover_cny": sum(item.gross_notional for item in trades),
        "completed_trade_count": len(trades),
        "incomplete_order_count": 0,
        "premium_gate_applied": False,
        "diagnostic_only": True,
    }


def metrics(equity: list[dict[str, object]], initial_capital: float = 10_000.0) -> dict[str, float | int | None]:
    if not equity:
        return {"days": 0, "total_return": None, "cagr": None, "annualized_volatility": None, "sharpe": None, "max_drawdown": None, "longest_recovery_days": None, "ending_value": None}
    values = [float(item["equity"]) for item in equity]
    daily = [values[i] / values[i - 1] - 1 for i in range(1, len(values)) if values[i - 1] > 0]
    years = max((len(values) - 1) / TRADING_DAYS_PER_YEAR, 1 / TRADING_DAYS_PER_YEAR)
    peak = values[0]
    drawdowns = []
    recovery = 0
    longest_recovery = 0
    for value in values:
        if value >= peak:
            peak = value
            recovery = 0
        else:
            recovery += 1
            longest_recovery = max(longest_recovery, recovery)
        drawdowns.append(value / peak - 1)
    volatility = statistics.pstdev(daily) * math.sqrt(TRADING_DAYS_PER_YEAR) if len(daily) > 1 else 0.0
    mean_daily = statistics.fmean(daily) if daily else 0.0
    daily_vol = statistics.pstdev(daily) if len(daily) > 1 else 0.0
    return {
        "days": len(values),
        "total_return": values[-1] / initial_capital - 1,
        "cagr": (values[-1] / initial_capital) ** (1 / years) - 1 if values[-1] > 0 else -1.0,
        "annualized_volatility": volatility,
        "sharpe": mean_daily / daily_vol * math.sqrt(TRADING_DAYS_PER_YEAR) if daily_vol else None,
        "max_drawdown": min(drawdowns),
        "longest_recovery_days": longest_recovery,
        "ending_value": values[-1],
    }


def benchmark_equity(
    usd_rows: dict[str, dict[str, float]], fx_rows: dict[str, dict[str, float]], dates: list[str], initial_capital: float = 10_000.0
) -> list[dict[str, object]]:
    usd_dates = sorted(usd_rows)
    fx_dates = sorted(fx_rows)
    last_fx = None
    first_usd = None
    first_fx = None
    values = []
    for day in dates:
        if day not in usd_rows:
            continue
        prior_fx = [item for item in fx_dates if item <= day]
        if prior_fx:
            last_fx = fx_rows[prior_fx[-1]]["close"]
        if last_fx is None:
            continue
        usd = usd_rows[day]["adjusted_close"]
        if first_usd is None:
            first_usd = usd
            first_fx = last_fx
        values.append({"date": day, "equity": initial_capital * usd / first_usd * last_fx / first_fx, "usd_level": usd, "usd_cny": last_fx})
    return values


def direct_attribution(rows: list[dict[str, object]]) -> dict[str, float | None]:
    if len(rows) < 2:
        return {"usd_return": None, "fx_return": None, "interaction": None, "cny_return": None}
    first = rows[0]
    last = rows[-1]
    usd_return = float(last["usd_level"]) / float(first["usd_level"]) - 1
    fx_return = float(last["usd_cny"]) / float(first["usd_cny"]) - 1
    interaction = usd_return * fx_return
    return {"usd_return": usd_return, "fx_return": fx_return, "interaction": interaction, "cny_return": (1 + usd_return) * (1 + fx_return) - 1}


def permute_returns(rows: dict[str, dict[str, float]], seed: int, noise: bool = False) -> dict[str, dict[str, float]]:
    dates = sorted(rows)
    returns = []
    for previous, current in zip(dates, dates[1:]):
        returns.append(rows[current]["close"] / rows[previous]["close"] - 1)
    rng = random.Random(seed)
    if noise:
        mean = statistics.fmean(returns) if returns else 0.0
        sigma = statistics.pstdev(returns) if len(returns) > 1 else 0.0
        returns = [rng.gauss(mean, sigma) for _ in returns]
    else:
        rng.shuffle(returns)
    prices = {dates[0]: rows[dates[0]]["close"]}
    for index, day in enumerate(dates[1:]):
        prices[day] = prices[dates[index]] * (1 + returns[index])
    return {day: {**rows[day], "close": prices[day], "open": prices[day]} for day in dates}
