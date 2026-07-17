"""Point-in-time, whole-lot ETF rotation research engine.

This module is deliberately independent from JoinQuant so that trading logic can
be tested before private platform code is touched. Public Eastmoney daily data is
used only as a research cross-check; JoinQuant remains the authoritative backtest
required by the goal.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from math import floor, sqrt
from typing import Any, Iterable

import numpy as np
import pandas as pd


ETF_META = {
    "510300": {"jq": "510300.XSHG", "name": "沪深300ETF", "class": "A股大盘"},
    "510500": {"jq": "510500.XSHG", "name": "中证500ETF", "class": "A股中盘"},
    "510880": {"jq": "510880.XSHG", "name": "红利ETF", "class": "红利价值"},
    "159915": {"jq": "159915.XSHE", "name": "创业板ETF", "class": "成长风格"},
    "518880": {"jq": "518880.XSHG", "name": "黄金ETF", "class": "黄金商品"},
}


@dataclass(frozen=True)
class StrategyConfig:
    momentum_days: int = 120
    moving_average_days: int = 200
    correlation_days: int = 120
    correlation_cap: float = 0.75
    rebalance_band: float = 0.10
    volatility_days: int = 0
    volatility_cap: float = 0.0
    eligibility_days: int = 252
    liquidity_days: int = 20
    minimum_average_amount: float = 20_000_000.0
    maximum_positions: int = 2
    lot_size: int = 100
    commission_rate: float = 0.0003
    minimum_commission: float = 5.0
    slippage_rate: float = 0.001
    initial_capital: float = 10_000.0
    cash_return: float = 0.0
    benchmark_cash_return: float = 0.02


@dataclass
class Trade:
    date: str
    signal_date: str
    code: str
    action: str
    shares: int
    raw_price: float
    fill_price: float
    notional: float
    commission: float
    slippage_cost: float
    reason: str


@dataclass
class SimulationResult:
    name: str
    variant: str
    daily_returns: pd.Series
    equity: pd.Series
    cash_ratio: pd.Series
    rounding_cash_ratio: pd.Series
    risk_off: pd.Series
    positions: pd.DataFrame
    daily_contribution: pd.DataFrame
    trades: list[Trade]
    contribution: dict[str, float]
    unavailable_orders: list[dict[str, str]]
    config: StrategyConfig


def _price_on(data: dict[str, pd.DataFrame], code: str, date: pd.Timestamp, field: str) -> float | None:
    frame = data[code]
    if date not in frame.index:
        return None
    value = frame.at[date, field]
    if pd.isna(value) or float(value) <= 0:
        return None
    return float(value)


def _last_close(data: dict[str, pd.DataFrame], code: str, date: pd.Timestamp) -> float | None:
    values = data[code].loc[:date, "close"].dropna()
    return float(values.iloc[-1]) if len(values) else None


def _calendar_history(
    data: dict[str, pd.DataFrame],
    code: str,
    calendar: pd.DatetimeIndex,
    signal_index: int,
) -> pd.DataFrame:
    return data[code].reindex(calendar[: signal_index + 1])


def eligible_assets(
    data: dict[str, pd.DataFrame],
    calendar: pd.DatetimeIndex,
    signal_index: int,
    config: StrategyConfig,
    pool: Iterable[str],
) -> dict[str, dict[str, float]]:
    """Return only assets knowable and liquid as of the signal date."""
    output: dict[str, dict[str, float]] = {}
    required = max(config.eligibility_days, config.moving_average_days, config.momentum_days + 1)
    for code in pool:
        history = _calendar_history(data, code, calendar, signal_index)
        closes = history["close"]
        first_valid = closes.first_valid_index()
        if first_valid is None:
            continue
        listed_sessions = int((calendar[: signal_index + 1] >= first_valid).sum())
        if listed_sessions < config.eligibility_days:
            continue
        recent_required = history.tail(required)
        if len(recent_required) < required or recent_required["close"].isna().any():
            continue
        liquidity = history.tail(config.liquidity_days)
        if len(liquidity) < config.liquidity_days:
            continue
        if liquidity[["close", "volume", "amount"]].isna().any().any():
            continue
        if (liquidity["volume"] <= 0).any() or float(liquidity["amount"].mean()) < config.minimum_average_amount:
            continue
        momentum = float(closes.iloc[-1] / closes.iloc[-1 - config.momentum_days] - 1)
        moving_average = float(closes.tail(config.moving_average_days).mean())
        close = float(closes.iloc[-1])
        if config.volatility_days > 0 and config.volatility_cap > 0:
            realized_volatility = float(
                closes.tail(config.volatility_days + 1).pct_change(fill_method=None).dropna().std(ddof=0) * sqrt(252)
            )
            if not np.isfinite(realized_volatility) or realized_volatility > config.volatility_cap:
                continue
        if momentum <= 0 or close <= moving_average:
            continue
        output[code] = {
            "momentum": momentum,
            "close": close,
            "moving_average": moving_average,
            "average_amount": float(liquidity["amount"].mean()),
        }
    return output


def select_assets(
    variant: str,
    data: dict[str, pd.DataFrame],
    calendar: pd.DatetimeIndex,
    signal_index: int,
    config: StrategyConfig,
    pool: list[str],
    buyhold_code: str | None = None,
) -> list[str]:
    if variant == "buyhold":
        return [buyhold_code] if buyhold_code else []
    eligible = eligible_assets(data, calendar, signal_index, config, pool)
    ranked = sorted(eligible, key=lambda code: eligible[code]["momentum"], reverse=True)
    if variant == "equal":
        # Equal-weight control has no trend filter, but must remain point-in-time eligible and liquid.
        available: list[str] = []
        for code in pool:
            history = _calendar_history(data, code, calendar, signal_index)
            closes = history["close"]
            first_valid = closes.first_valid_index()
            if first_valid is None or int((calendar[: signal_index + 1] >= first_valid).sum()) < config.eligibility_days:
                continue
            liquidity = history.tail(config.liquidity_days)
            if len(liquidity) < config.liquidity_days or liquidity[["close", "volume", "amount"]].isna().any().any():
                continue
            if (liquidity["volume"] <= 0).any() or float(liquidity["amount"].mean()) < config.minimum_average_amount:
                continue
            available.append(code)
        return available
    if variant == "v1":
        return ranked[:1]
    if variant == "v2":
        return ranked[: config.maximum_positions]
    if variant != "v3" or not ranked:
        return []
    selected = [ranked[0]]
    if config.maximum_positions == 1:
        return selected
    first_returns = (
        _calendar_history(data, ranked[0], calendar, signal_index)["close"]
        .tail(config.correlation_days + 1)
        .pct_change(fill_method=None)
    )
    for code in ranked[1:]:
        candidate_returns = (
            _calendar_history(data, code, calendar, signal_index)["close"]
            .tail(config.correlation_days + 1)
            .pct_change(fill_method=None)
        )
        pair = pd.concat([first_returns, candidate_returns], axis=1).dropna()
        if len(pair) < int(config.correlation_days * 0.8):
            continue
        correlation = float(pair.iloc[:, 0].corr(pair.iloc[:, 1]))
        if np.isfinite(correlation) and correlation <= config.correlation_cap:
            selected.append(code)
            break
    return selected


def _commission(notional: float, config: StrategyConfig, multiplier: float) -> float:
    if notional <= 0:
        return 0.0
    return max(config.minimum_commission * multiplier, notional * config.commission_rate * multiplier)


def _affordable_buy_quantity(cash: float, desired: int, fill_price: float, config: StrategyConfig, multiplier: float) -> int:
    quantity = max(0, desired // config.lot_size * config.lot_size)
    while quantity > 0:
        notional = quantity * fill_price
        if notional + _commission(notional, config, multiplier) <= cash + 1e-9:
            return quantity
        quantity -= config.lot_size
    return 0


def _execution_schedule(
    calendar: pd.DatetimeIndex,
    start: pd.Timestamp,
    end: pd.Timestamp,
    execution_delay: int,
    monthly: bool,
) -> dict[int, int]:
    indices = [index for index, date in enumerate(calendar) if start <= date <= end]
    if not indices:
        return {}
    if not monthly:
        first = indices[0]
        return {first + execution_delay: max(0, first - 1)} if first + execution_delay <= indices[-1] else {}
    first_by_month: dict[str, int] = {}
    for index in indices:
        first_by_month.setdefault(calendar[index].strftime("%Y-%m"), index)
    schedule: dict[int, int] = {}
    for first in first_by_month.values():
        execution = first + execution_delay
        if execution <= indices[-1]:
            schedule[execution] = max(0, first - 1)
    return schedule


def simulate(
    name: str,
    variant: str,
    data: dict[str, pd.DataFrame],
    calendar: pd.DatetimeIndex,
    start: str,
    end: str,
    config: StrategyConfig,
    pool: list[str] | None = None,
    buyhold_code: str | None = None,
    cost_multiplier: float = 1.0,
    execution_delay: int = 0,
) -> SimulationResult:
    pool = pool or list(ETF_META)
    start_ts = pd.Timestamp(start)
    end_ts = pd.Timestamp(end)
    simulation_indices = [index for index, date in enumerate(calendar) if start_ts <= date <= end_ts]
    if not simulation_indices:
        raise ValueError("No trading days in requested range")
    monthly = variant != "buyhold"
    schedule = _execution_schedule(calendar, start_ts, end_ts, execution_delay, monthly)
    cash = config.initial_capital
    shares = {code: 0 for code in data}
    trades: list[Trade] = []
    unavailable: list[dict[str, str]] = []
    contribution = {code: 0.0 for code in data}
    equity_values: list[float] = []
    returns: list[float] = []
    cash_ratios: list[float] = []
    rounding_cash_ratios: list[float] = []
    risk_off_rows: list[float] = []
    position_rows: list[dict[str, int]] = []
    contribution_rows: list[dict[str, float]] = []
    dates: list[pd.Timestamp] = []
    previous_equity = config.initial_capital
    previous_date: pd.Timestamp | None = None
    chosen_once = False
    active_selection: list[str] = []

    for index in simulation_indices:
        date = calendar[index]
        dates.append(date)
        signal_index = schedule.get(index)
        traded_today = signal_index is not None and (variant != "buyhold" or not chosen_once)
        opening_shares = dict(shares)
        daily_contribution = {code: 0.0 for code in data}
        opens: dict[str, float | None] = {code: None for code in data}
        if traded_today:
            signal_date = calendar[signal_index]
            selected = select_assets(variant, data, calendar, signal_index, config, pool, buyhold_code)
            active_selection = list(selected)
            chosen_once = True
            opens = {code: _price_on(data, code, date, "open") for code in data}
            marks = {
                code: opens[code] if opens[code] is not None else _last_close(data, code, previous_date or signal_date)
                for code in data
            }
            portfolio_open = cash + sum(shares[code] * (marks[code] or 0.0) for code in data)
            target_weight = 1.0 / len(selected) if selected else 0.0
            target_shares: dict[str, int] = {}
            for code in data:
                raw_open = opens[code]
                if code not in selected:
                    target_shares[code] = 0
                elif raw_open is None:
                    target_shares[code] = shares[code]
                    unavailable.append({"date": str(date.date()), "code": code, "reason": "开盘价不可用，无法调仓"})
                else:
                    buy_price = raw_open * (1 + config.slippage_rate * cost_multiplier)
                    target_value = portfolio_open * target_weight
                    target_shares[code] = floor(target_value / (buy_price * config.lot_size)) * config.lot_size
                    if target_shares[code] == 0 and shares[code] == 0:
                        unavailable.append({
                            "date": str(date.date()),
                            "code": code,
                            "reason": "目标资金不足一手或不足支付最低佣金",
                        })
                    if variant == "v3":
                        difference_value = abs(target_shares[code] - shares[code]) * raw_open
                        if difference_value / max(portfolio_open, 1.0) < config.rebalance_band:
                            target_shares[code] = shares[code]

            # Sell first so proceeds can fund buys.
            for code in data:
                quantity = max(0, shares[code] - target_shares[code])
                if quantity == 0:
                    continue
                raw_open = opens[code]
                if raw_open is None:
                    unavailable.append({"date": str(date.date()), "code": code, "reason": "开盘价不可用，卖出跳过"})
                    continue
                fill_price = raw_open * (1 - config.slippage_rate * cost_multiplier)
                notional = quantity * fill_price
                commission = _commission(notional, config, cost_multiplier)
                slippage_cost = quantity * raw_open * config.slippage_rate * cost_multiplier
                cash += notional - commission
                shares[code] -= quantity
                daily_contribution[code] -= commission + slippage_cost
                trades.append(Trade(
                    str(date.date()), str(signal_date.date()), code, "sell", quantity,
                    raw_open, fill_price, notional, commission, slippage_cost,
                    "月度目标变化或趋势失效，下一交易时点卖出",
                ))

            for code in selected:
                desired = max(0, target_shares[code] - shares[code])
                if desired == 0:
                    continue
                raw_open = opens[code]
                if raw_open is None:
                    continue
                fill_price = raw_open * (1 + config.slippage_rate * cost_multiplier)
                quantity = _affordable_buy_quantity(cash, desired, fill_price, config, cost_multiplier)
                if quantity == 0:
                    unavailable.append({"date": str(date.date()), "code": code, "reason": "现金不足一手或不足支付最低佣金"})
                    continue
                notional = quantity * fill_price
                commission = _commission(notional, config, cost_multiplier)
                slippage_cost = quantity * raw_open * config.slippage_rate * cost_multiplier
                cash -= notional + commission
                shares[code] += quantity
                daily_contribution[code] -= commission + slippage_cost
                trades.append(Trade(
                    str(date.date()), str(signal_date.date()), code, "buy", quantity,
                    raw_open, fill_price, notional, commission, slippage_cost,
                    "使用前一交易日信号，在下一交易时点按整手买入",
                ))

        # Attribute close-to-close P&L around the execution price. This makes the sum of
        # per-ETF contributions reconcile with portfolio P&L after explicit friction.
        for code in data:
            current_close = _last_close(data, code, date)
            previous_close = _last_close(data, code, previous_date) if previous_date is not None else None
            if current_close is None:
                continue
            if traded_today and opens[code] is not None:
                if previous_close is not None:
                    daily_contribution[code] += opening_shares[code] * (opens[code] - previous_close)
                daily_contribution[code] += shares[code] * (current_close - opens[code])
            elif previous_close is not None:
                daily_contribution[code] += shares[code] * (current_close - previous_close)

        marked_value = 0.0
        for code in data:
            close = _last_close(data, code, date)
            if close is not None:
                marked_value += shares[code] * close
        equity = cash + marked_value
        daily_return = equity / previous_equity - 1 if previous_equity > 0 else 0.0
        equity_values.append(equity)
        returns.append(daily_return)
        cash_ratios.append(cash / equity if equity > 0 else 1.0)
        rounding_cash_ratios.append(cash / equity if equity > 0 and active_selection else 0.0)
        risk_off_rows.append(0.0 if active_selection else 1.0)
        position_rows.append(dict(shares))
        contribution_rows.append(daily_contribution)
        previous_equity = equity
        previous_date = date

    index = pd.DatetimeIndex(dates, name="date")
    contribution_frame = pd.DataFrame(contribution_rows, index=index).fillna(0.0)
    contribution = {code: float(contribution_frame[code].sum()) for code in contribution_frame}
    return SimulationResult(
        name=name,
        variant=variant,
        daily_returns=pd.Series(returns, index=index, name="return"),
        equity=pd.Series(equity_values, index=index, name="equity"),
        cash_ratio=pd.Series(cash_ratios, index=index, name="cash_ratio"),
        rounding_cash_ratio=pd.Series(rounding_cash_ratios, index=index, name="rounding_cash_ratio"),
        risk_off=pd.Series(risk_off_rows, index=index, name="risk_off"),
        positions=pd.DataFrame(position_rows, index=index).fillna(0).astype(int),
        daily_contribution=contribution_frame,
        trades=trades,
        contribution=contribution,
        unavailable_orders=unavailable,
        config=config,
    )


def metric_from_returns(
    returns: pd.Series,
    risk_free_rate: float = 0.02,
    cash_ratio: pd.Series | None = None,
) -> dict[str, float | int | None]:
    clean = returns.dropna().astype(float)
    if len(clean) == 0:
        raise ValueError("No returns")
    growth = (1 + clean).cumprod()
    total_return = float(growth.iloc[-1] - 1)
    years = len(clean) / 252
    cagr = float(growth.iloc[-1] ** (1 / years) - 1) if years > 0 and growth.iloc[-1] > 0 else -1.0
    daily_rf = (1 + risk_free_rate) ** (1 / 252) - 1
    excess = clean - daily_rf
    volatility = float(clean.std(ddof=0) * sqrt(252))
    sharpe = float(excess.mean() / clean.std(ddof=0) * sqrt(252)) if clean.std(ddof=0) > 0 else 0.0
    downside = np.minimum(excess.to_numpy(), 0.0)
    downside_deviation = float(np.sqrt(np.mean(np.square(downside))))
    sortino = float(excess.mean() / downside_deviation * sqrt(252)) if downside_deviation > 0 else 0.0
    running_peak = growth.cummax()
    drawdown = growth / running_peak - 1
    max_drawdown = float(-drawdown.min())
    underwater = drawdown < -1e-12
    longest = 0
    current = 0
    for value in underwater:
        current = current + 1 if bool(value) else 0
        longest = max(longest, current)
    calmar = cagr / max_drawdown if max_drawdown > 0 else 0.0
    monthly = clean.groupby(clean.index.to_period("M")).apply(lambda values: float((1 + values).prod() - 1))
    yearly = clean.groupby(clean.index.year).apply(lambda values: float((1 + values).prod() - 1))
    rolling = (1 + clean).rolling(252).apply(np.prod, raw=True) - 1
    return {
        "trading_days": int(len(clean)),
        "total_return_pct": round(total_return * 100, 4),
        "cagr_pct": round(cagr * 100, 4),
        "max_drawdown_pct": round(max_drawdown * 100, 4),
        "longest_underwater_days": int(longest),
        "volatility_pct": round(volatility * 100, 4),
        "sharpe": round(sharpe, 4),
        "sortino": round(sortino, 4),
        "calmar": round(calmar, 4),
        "best_day_pct": round(float(clean.max()) * 100, 4),
        "worst_day_pct": round(float(clean.min()) * 100, 4),
        "best_month_pct": round(float(monthly.max()) * 100, 4),
        "worst_month_pct": round(float(monthly.min()) * 100, 4),
        "best_year_pct": round(float(yearly.max()) * 100, 4),
        "worst_year_pct": round(float(yearly.min()) * 100, 4),
        "positive_rolling_12m_pct": round(float((rolling.dropna() > 0).mean()) * 100, 4) if rolling.notna().any() else None,
        "average_cash_pct": round(float(cash_ratio.reindex(clean.index).mean()) * 100, 4) if cash_ratio is not None else None,
    }


def segment_metrics(result: SimulationResult, start: str, end: str) -> dict[str, Any]:
    returns = result.daily_returns.loc[pd.Timestamp(start): pd.Timestamp(end)]
    cash_ratio = result.cash_ratio.reindex(returns.index)
    metrics = metric_from_returns(returns, cash_ratio=cash_ratio)
    trades = [trade for trade in result.trades if start <= trade.date <= end]
    metrics.update({
        "trade_orders": len(trades),
        "commission": round(sum(trade.commission for trade in trades), 4),
        "slippage_cost": round(sum(trade.slippage_cost for trade in trades), 4),
        "turnover_pct": round(
            sum(trade.notional for trade in trades) / result.config.initial_capital * 100,
            4,
        ),
        "unavailable_orders": sum(1 for item in result.unavailable_orders if start <= item["date"] <= end),
        "average_rounding_cash_pct": round(float(result.rounding_cash_ratio.reindex(returns.index).mean()) * 100, 4),
        "risk_off_days_pct": round(float(result.risk_off.reindex(returns.index).mean()) * 100, 4),
    })
    return metrics


def annual_returns(result: SimulationResult, start: str, end: str) -> dict[str, float]:
    returns = result.daily_returns.loc[pd.Timestamp(start): pd.Timestamp(end)]
    values = returns.groupby(returns.index.year).apply(lambda rows: float((1 + rows).prod() - 1))
    return {str(int(year)): round(float(value) * 100, 4) for year, value in values.items()}


def monthly_returns(result: SimulationResult, start: str, end: str) -> dict[str, float]:
    returns = result.daily_returns.loc[pd.Timestamp(start): pd.Timestamp(end)]
    values = returns.groupby(returns.index.to_period("M")).apply(lambda rows: float((1 + rows).prod() - 1))
    return {str(period): round(float(value) * 100, 4) for period, value in values.items()}


def serializable_result(result: SimulationResult, start: str, end: str) -> dict[str, Any]:
    start_ts = pd.Timestamp(start)
    end_ts = pd.Timestamp(end)
    contribution = result.daily_contribution.loc[start_ts:end_ts].sum()
    segment_returns = result.daily_returns.loc[start_ts:end_ts]
    previous_equity = result.equity.shift(1).reindex(segment_returns.index).fillna(result.config.initial_capital)
    contribution_returns = result.daily_contribution.loc[start_ts:end_ts].div(previous_equity, axis=0)
    portfolio_variance = float(segment_returns.var(ddof=0))
    risk_contribution = {}
    for code in contribution_returns:
        covariance = float(np.cov(contribution_returns[code], segment_returns, ddof=0)[0, 1])
        risk_contribution[code] = round(covariance / portfolio_variance * 100, 4) if portfolio_variance > 0 else 0.0
    return {
        "name": result.name,
        "variant": result.variant,
        "config": asdict(result.config),
        "metrics": segment_metrics(result, start, end),
        "annual_returns_pct": annual_returns(result, start, end),
        "monthly_returns_pct": monthly_returns(result, start, end),
        "contribution_cny": {code: round(float(value), 4) for code, value in contribution.items()},
        "risk_contribution_pct": risk_contribution,
        "trades": [asdict(trade) for trade in result.trades if start <= trade.date <= end],
        "unavailable_orders": [item for item in result.unavailable_orders if start <= item["date"] <= end],
    }
