"""Run preregistered development or final ETF rotation research."""

from __future__ import annotations

import argparse
import json
import time
import urllib.parse
from itertools import combinations
from dataclasses import replace
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd
import requests

from research_engine import (
    ETF_META,
    StrategyConfig,
    metric_from_returns,
    segment_metrics,
    serializable_result,
    simulate,
)


ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
RESULTS_DIR = ROOT / "results"
RESEARCH_START = "2015-01-05"
RESEARCH_END = "2018-12-28"
VALIDATION_START = "2019-01-02"
VALIDATION_END = "2022-12-30"
FINAL_START = "2023-01-03"
FINAL_END = "2026-07-17"
POOL = list(ETF_META)


def eastmoney_secid(code: str) -> str:
    return f"0.{code}" if code.startswith(("15", "16")) else f"1.{code}"


def fetch_history(code: str, end: str) -> tuple[pd.DataFrame, str]:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    cache = DATA_DIR / f"{code}_{end.replace('-', '')}.csv"
    params = {
        "secid": eastmoney_secid(code),
        "klt": "101",
        "fqt": "1",
        "lmt": "5000",
        "beg": "20000101",
        "end": end.replace("-", ""),
        "fields1": "f1,f2,f3,f4,f5,f6",
        "fields2": "f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61",
    }
    source_url = "https://push2his.eastmoney.com/api/qt/stock/kline/get?" + urllib.parse.urlencode(params)
    if cache.exists():
        frame = pd.read_csv(cache, parse_dates=["date"]).set_index("date")
        return frame, source_url
    payload = None
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) QuantPilot-ETF-Research/1.0",
        "Accept": "application/json,text/plain,*/*",
        "Referer": "https://quote.eastmoney.com/",
    }
    errors = []
    for attempt in range(3):
        try:
            response = requests.get(source_url, headers=headers, timeout=20)
            response.raise_for_status()
            payload = response.json()
            if payload.get("data", {}).get("klines"):
                break
            raise RuntimeError("empty klines")
        except Exception as error:  # bounded retry; never loops indefinitely
            errors.append(str(error))
            time.sleep(0.8 * (2 ** attempt))
    if payload is None or not payload.get("data", {}).get("klines"):
        return fetch_yahoo_history(code, end, errors)
    rows = payload.get("data", {}).get("klines", [])
    parsed = []
    for row in rows:
        fields = row.split(",")
        if len(fields) < 7:
            continue
        parsed.append({
            "date": fields[0],
            "open": float(fields[1]),
            "close": float(fields[2]),
            "high": float(fields[3]),
            "low": float(fields[4]),
            "volume": float(fields[5]),
            "amount": float(fields[6]),
        })
    frame = pd.DataFrame(parsed)
    if len(frame) < 300:
        raise RuntimeError(f"{code} history is insufficient")
    frame["date"] = pd.to_datetime(frame["date"])
    frame = frame.set_index("date").sort_index()
    frame.reset_index().to_csv(cache, index=False, encoding="utf-8-sig")
    return frame, source_url


def fetch_yahoo_history(code: str, end: str, upstream_errors: list[str]) -> tuple[pd.DataFrame, str]:
    yahoo_symbol = f"{code}.SZ" if code.startswith(("15", "16")) else f"{code}.SS"
    period1 = int(pd.Timestamp("2000-01-01", tz="UTC").timestamp())
    period2 = int((pd.Timestamp(end, tz="UTC") + pd.Timedelta(days=1)).timestamp())
    params = {
        "period1": period1,
        "period2": period2,
        "interval": "1d",
        "events": "history",
        "includeAdjustedClose": "true",
    }
    source_url = "https://query1.finance.yahoo.com/v8/finance/chart/" + yahoo_symbol + "?" + urllib.parse.urlencode(params)
    response = requests.get(source_url, headers={"User-Agent": "Mozilla/5.0 QuantPilot-ETF-Research/1.0"}, timeout=20)
    response.raise_for_status()
    payload = response.json().get("chart", {}).get("result", [None])[0]
    if not payload:
        raise RuntimeError(f"Both providers failed for {code}: {'; '.join(upstream_errors)}")
    timestamps = payload.get("timestamp", [])
    quote = payload.get("indicators", {}).get("quote", [{}])[0]
    adjusted = payload.get("indicators", {}).get("adjclose", [{}])[0].get("adjclose", [])
    rows = []
    for index, timestamp in enumerate(timestamps):
        raw_close = quote.get("close", [None] * len(timestamps))[index]
        adjusted_close = adjusted[index] if index < len(adjusted) else raw_close
        if raw_close in (None, 0) or adjusted_close is None:
            continue
        factor = adjusted_close / raw_close
        raw_open = quote.get("open", [None] * len(timestamps))[index]
        raw_high = quote.get("high", [None] * len(timestamps))[index]
        raw_low = quote.get("low", [None] * len(timestamps))[index]
        volume = quote.get("volume", [0] * len(timestamps))[index] or 0
        if raw_open is None or raw_high is None or raw_low is None:
            continue
        rows.append({
            "date": pd.to_datetime(timestamp, unit="s", utc=True).tz_convert("Asia/Shanghai").tz_localize(None).normalize(),
            "open": raw_open * factor,
            "close": adjusted_close,
            "high": raw_high * factor,
            "low": raw_low * factor,
            "volume": float(volume),
            "amount": float(volume) * float(adjusted_close),
        })
    frame = pd.DataFrame(rows).set_index("date").sort_index()
    if len(frame) < 300:
        raise RuntimeError(f"Yahoo fallback history is insufficient for {code}")
    cache = DATA_DIR / f"{code}_{end.replace('-', '')}.csv"
    frame.reset_index().to_csv(cache, index=False, encoding="utf-8-sig")
    return frame, source_url


def load_data(end: str) -> tuple[dict[str, pd.DataFrame], dict[str, str]]:
    data: dict[str, pd.DataFrame] = {}
    sources: dict[str, str] = {}
    for code in POOL:
        data[code], sources[code] = fetch_history(code, end)
    return data, sources


def common_calendar(data: dict[str, pd.DataFrame], end: str) -> pd.DatetimeIndex:
    # 510300 is liquid and provides the exchange calendar needed for point-in-time checks.
    return data["510300"].loc[:pd.Timestamp(end)].index


def run_controls_and_candidates(
    data: dict[str, pd.DataFrame],
    calendar: pd.DatetimeIndex,
    end: str,
    config: StrategyConfig,
) -> dict[str, Any]:
    definitions = [
        ("沪深300ETF买入持有", "buyhold", "510300"),
        ("黄金ETF买入持有", "buyhold", "518880"),
        ("ETF池等权月度再平衡", "equal", None),
        ("V1 单资产双动量", "v1", None),
        ("V2 双资产等权双动量", "v2", None),
        ("V3 低相关双资产", "v3", None),
    ]
    results = {}
    for name, variant, code in definitions:
        results[variant if code is None else f"{variant}_{code}"] = simulate(
            name,
            variant,
            data,
            calendar,
            RESEARCH_START,
            end,
            config,
            POOL,
            buyhold_code=code,
        )
    return results


def choose_candidate(results: dict[str, Any]) -> dict[str, Any]:
    candidates = []
    complexity = {"v1": 1, "v2": 2, "v3": 3}
    for variant in ("v1", "v2", "v3"):
        metrics = segment_metrics(results[variant], VALIDATION_START, VALIDATION_END)
        candidates.append({"variant": variant, "metrics": metrics, "complexity": complexity[variant]})
    eligible = [
        item for item in candidates
        if item["metrics"]["cagr_pct"] > 0 and item["metrics"]["max_drawdown_pct"] <= 25
    ]
    if not eligible:
        return {"recommended": None, "reason": "所有候选在验证期均未同时满足正CAGR与最大回撤不超过25%", "candidates": candidates}
    best = max(eligible, key=lambda item: item["metrics"]["sharpe"])
    simpler = [
        item for item in eligible
        if item["complexity"] < best["complexity"]
        and best["metrics"]["sharpe"] - item["metrics"]["sharpe"] < 0.10
    ]
    if simpler:
        best = min(simpler, key=lambda item: item["complexity"])
        reason = "复杂候选的验证期Sharpe优势不足0.10，按预注册规则选择更简单结构"
    else:
        reason = "在满足验证期正CAGR与回撤门槛的候选中，选择Sharpe最高结构"
    return {"recommended": best["variant"], "reason": reason, "candidates": candidates}


def development() -> Path:
    end = VALIDATION_END
    data, sources = load_data(end)
    calendar = common_calendar(data, end)
    config = StrategyConfig()
    results = run_controls_and_candidates(data, calendar, end, config)
    selection = choose_candidate(results)
    payload = {
        "stage": "development_only_no_final_data",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "data_end": end,
        "data_sources": sources,
        "pool": ETF_META,
        "research_period": [RESEARCH_START, RESEARCH_END],
        "validation_period": [VALIDATION_START, VALIDATION_END],
        "config": config.__dict__,
        "selection": selection,
        "results": {
            key: {
                "research": segment_metrics(result, RESEARCH_START, RESEARCH_END),
                "validation": segment_metrics(result, VALIDATION_START, VALIDATION_END),
            }
            for key, result in results.items()
        },
    }
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    output = RESULTS_DIR / "development_summary.json"
    output.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"output": str(output), "selection": selection, "results": payload["results"]}, ensure_ascii=False, indent=2))
    return output


def correction_round1() -> Path:
    end = VALIDATION_END
    data, sources = load_data(end)
    calendar = common_calendar(data, end)
    configurations = [
        ("fast_60_120", StrategyConfig(momentum_days=60, moving_average_days=120, correlation_days=60)),
        ("base_120_200", StrategyConfig()),
        ("slow_180_240", StrategyConfig(momentum_days=180, moving_average_days=240, correlation_days=180)),
    ]
    rows = []
    for label, config in configurations:
        result = simulate(
            f"V1 {label}", "v1", data, calendar,
            RESEARCH_START, end, config, POOL,
        )
        research_metrics = segment_metrics(result, RESEARCH_START, RESEARCH_END)
        validation_metrics = segment_metrics(result, VALIDATION_START, VALIDATION_END)
        passed = all([
            research_metrics["cagr_pct"] > 0,
            research_metrics["max_drawdown_pct"] <= 35,
            research_metrics["sharpe"] > 0,
            validation_metrics["cagr_pct"] > 0,
            validation_metrics["max_drawdown_pct"] <= 35,
            validation_metrics["sharpe"] > 0,
        ])
        rows.append({
            "label": label,
            "config": config.__dict__,
            "research": research_metrics,
            "validation": validation_metrics,
            "passed": passed,
            "worst_drawdown_pct": max(research_metrics["max_drawdown_pct"], validation_metrics["max_drawdown_pct"]),
            "worst_sharpe": min(research_metrics["sharpe"], validation_metrics["sharpe"]),
        })
    passing = [row for row in rows if row["passed"]]
    chosen = None
    if passing:
        chosen = sorted(passing, key=lambda row: (row["worst_drawdown_pct"], -row["worst_sharpe"]))[0]["label"]
    payload = {
        "stage": "parameter_correction_round_1_no_final_data",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "data_end": end,
        "data_sources": sources,
        "locked_selection_rule": "先最小化两段较差最大回撤，再最大化两段较差Sharpe",
        "rows": rows,
        "chosen": chosen,
        "round_2_allowed": chosen is None,
    }
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    output = RESULTS_DIR / "correction_round_1.json"
    output.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"output": str(output), "chosen": chosen, "round_2_allowed": chosen is None, "rows": rows}, ensure_ascii=False, indent=2))
    return output


def correction_round2() -> Path:
    end = VALIDATION_END
    data, sources = load_data(end)
    calendar = common_calendar(data, end)
    config = StrategyConfig(volatility_days=20, volatility_cap=0.35)
    result = simulate(
        "V1 固定波动闸门", "v1", data, calendar,
        RESEARCH_START, end, config, POOL,
    )
    research_metrics = segment_metrics(result, RESEARCH_START, RESEARCH_END)
    validation_metrics = segment_metrics(result, VALIDATION_START, VALIDATION_END)
    passed = all([
        research_metrics["cagr_pct"] > 0,
        research_metrics["max_drawdown_pct"] <= 35,
        research_metrics["sharpe"] > 0,
        validation_metrics["cagr_pct"] > 0,
        validation_metrics["max_drawdown_pct"] <= 35,
        validation_metrics["sharpe"] > 0,
    ])
    payload = {
        "stage": "parameter_correction_round_2_no_final_data",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "data_end": end,
        "data_sources": sources,
        "config": config.__dict__,
        "research": research_metrics,
        "validation": validation_metrics,
        "passed": passed,
        "final_lock_rule": (
            "lock_v1_with_volatility_guard" if passed
            else "lock_original_v1_120_200_for_negative_final_audit"
        ),
        "further_corrections_allowed": False,
    }
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    output = RESULTS_DIR / "correction_round_2.json"
    output.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"output": str(output), **payload}, ensure_ascii=False, indent=2))
    return output


def final() -> Path:
    lock_path = ROOT / "FINAL_SELECTION.json"
    if not lock_path.exists():
        raise RuntimeError("FINAL_SELECTION.json is required before final data may be loaded")
    selection = json.loads(lock_path.read_text(encoding="utf-8"))
    variant = selection["variant"]
    if variant not in {"v1", "v2", "v3"}:
        raise RuntimeError("Invalid locked final variant")
    data, sources = load_data(FINAL_END)
    calendar = common_calendar(data, FINAL_END)
    config = StrategyConfig(**selection["config"])
    candidate = simulate(
        selection["strategy_name"], variant, data, calendar,
        RESEARCH_START, FINAL_END, config, POOL,
    )
    buyhold_300 = simulate(
        "沪深300ETF买入持有", "buyhold", data, calendar,
        RESEARCH_START, FINAL_END, config, POOL, buyhold_code="510300",
    )
    buyhold_gold = simulate(
        "黄金ETF买入持有", "buyhold", data, calendar,
        RESEARCH_START, FINAL_END, config, POOL, buyhold_code="518880",
    )
    equal_pool = simulate(
        "ETF池等权月度再平衡", "equal", data, calendar,
        RESEARCH_START, FINAL_END, config, POOL,
    )
    simple_v1 = simulate(
        "V1 单资产双动量", "v1", data, calendar,
        RESEARCH_START, FINAL_END, StrategyConfig(), POOL,
    )
    controls = {
        "buyhold_510300": serializable_result(buyhold_300, FINAL_START, FINAL_END),
        "buyhold_518880": serializable_result(buyhold_gold, FINAL_START, FINAL_END),
        "equal": serializable_result(equal_pool, FINAL_START, FINAL_END),
        "v1": serializable_result(simple_v1, FINAL_START, FINAL_END),
    }
    stress: dict[str, Any] = {}
    for multiplier in (2.0, 3.0):
        stressed = simulate(
            f"{variant} {multiplier}x成本", variant, data, calendar,
            RESEARCH_START, FINAL_END, config, POOL, cost_multiplier=multiplier,
        )
        stress[f"cost_{multiplier:.0f}x"] = segment_metrics(stressed, FINAL_START, FINAL_END)
    delayed = simulate(
        f"{variant} 额外延迟", variant, data, calendar,
        RESEARCH_START, FINAL_END, config, POOL, execution_delay=1,
    )
    stress["one_more_trading_day_delay"] = segment_metrics(delayed, FINAL_START, FINAL_END)
    neighbor_configs = [
        replace(config, momentum_days=90, moving_average_days=180, correlation_days=90, correlation_cap=0.70),
        config,
        replace(config, momentum_days=150, moving_average_days=220, correlation_days=150, correlation_cap=0.80),
    ]
    stress["parameter_neighbors"] = []
    for index, neighbor in enumerate(neighbor_configs):
        tested = simulate(
            f"邻域{index + 1}", variant, data, calendar,
            RESEARCH_START, FINAL_END, neighbor, POOL,
        )
        stress["parameter_neighbors"].append({
            "config": neighbor.__dict__,
            "metrics": segment_metrics(tested, FINAL_START, FINAL_END),
        })
    final_metrics = segment_metrics(candidate, FINAL_START, FINAL_END)
    full_metrics = segment_metrics(candidate, RESEARCH_START, FINAL_END)
    final_returns = candidate.daily_returns.loc[pd.Timestamp(FINAL_START): pd.Timestamp(FINAL_END)]
    cash_daily = (1 + config.benchmark_cash_return) ** (1 / 252) - 1
    cash_control = metric_from_returns(pd.Series(cash_daily, index=final_returns.index))

    full_returns = candidate.daily_returns.loc[pd.Timestamp(RESEARCH_START): pd.Timestamp(FINAL_END)]
    annual = full_returns.groupby(full_returns.index.year).apply(lambda rows: float((1 + rows).prod() - 1))
    best_year = int(annual.idxmax())
    without_best_year = full_returns[full_returns.index.year != best_year]
    delete_best_year = {
        "deleted_year": best_year,
        "deleted_year_return_pct": round(float(annual.loc[best_year]) * 100, 4),
        "remaining_metrics": metric_from_returns(without_best_year),
    }

    full_contribution = candidate.daily_contribution.loc[pd.Timestamp(RESEARCH_START): pd.Timestamp(FINAL_END)].sum()
    best_etf = str(full_contribution.idxmax())
    reduced_pool = [code for code in POOL if code != best_etf]
    without_best_etf = simulate(
        f"{variant} 删除最好ETF {best_etf}", variant, data, calendar,
        RESEARCH_START, FINAL_END, config, reduced_pool,
    )
    delete_best_etf = {
        "deleted_etf": best_etf,
        "deleted_etf_name": ETF_META[best_etf]["name"],
        "deleted_contribution_cny": round(float(full_contribution.loc[best_etf]), 4),
        "remaining_metrics": segment_metrics(without_best_etf, RESEARCH_START, FINAL_END),
    }

    monthly = full_returns.groupby(full_returns.index.to_period("M")).apply(lambda rows: float((1 + rows).prod() - 1))
    positive_year_sum = float(annual[annual > 0].sum())
    positive_month_sum = float(monthly[monthly > 0].sum())
    concentration = {
        "best_year": best_year,
        "best_year_return_pct": round(float(annual.max()) * 100, 4),
        "best_year_share_of_positive_year_returns_pct": round(float(annual.max()) / positive_year_sum * 100, 4) if positive_year_sum > 0 else None,
        "best_month": str(monthly.idxmax()),
        "best_month_return_pct": round(float(monthly.max()) * 100, 4),
        "best_month_share_of_positive_month_returns_pct": round(float(monthly.max()) / positive_month_sum * 100, 4) if positive_month_sum > 0 else None,
    }

    benchmark_close = data["510300"]["close"].reindex(calendar).ffill()
    benchmark_ma = benchmark_close.rolling(200).mean()
    benchmark_60d = benchmark_close.pct_change(60, fill_method=None)
    regime = pd.Series("sideways", index=calendar)
    regime[(benchmark_close > benchmark_ma) & (benchmark_60d > 0.05)] = "bull"
    regime[(benchmark_close < benchmark_ma) & (benchmark_60d < -0.05)] = "bear"
    market_regimes = {}
    for label in ("bull", "bear", "sideways"):
        dates = regime[regime == label].index.intersection(final_returns.index)
        selected_returns = final_returns.reindex(dates).dropna()
        market_regimes[label] = metric_from_returns(selected_returns) if len(selected_returns) else None

    close_returns = pd.DataFrame({
        code: data[code]["close"].reindex(calendar).ffill().pct_change(fill_method=None)
        for code in POOL
    })
    rolling_pairs = [
        close_returns[first].rolling(config.correlation_days).corr(close_returns[second])
        for first, second in combinations(POOL, 2)
    ]
    average_correlation = pd.concat(rolling_pairs, axis=1).mean(axis=1)
    high_correlation_dates = average_correlation[average_correlation >= 0.80].index.intersection(final_returns.index)
    high_correlation_returns = final_returns.reindex(high_correlation_dates).dropna()
    correlation_stress = {
        "threshold": 0.80,
        "trading_days": int(len(high_correlation_returns)),
        "metrics": metric_from_returns(high_correlation_returns) if len(high_correlation_returns) else None,
    }

    current_positions = {
        code: int(shares)
        for code, shares in candidate.positions.iloc[-1].items()
        if int(shares) > 0
    }
    current_holding = {
        "date": str(candidate.equity.index[-1].date()),
        "equity_cny": round(float(candidate.equity.iloc[-1]), 2),
        "cash_cny": round(float(candidate.equity.iloc[-1] * candidate.cash_ratio.iloc[-1]), 2),
        "positions": current_positions,
        "whole_lot_rule": "所有持仓数量均为100份整数倍",
    }
    rolling_gate = final_metrics["positive_rolling_12m_pct"] is not None and final_metrics["positive_rolling_12m_pct"] >= 55
    neighbor_passes = sum(
        item["metrics"]["cagr_pct"] > 0 and item["metrics"]["max_drawdown_pct"] <= 30
        for item in stress["parameter_neighbors"]
    )
    v1_metrics = segment_metrics(simple_v1, FINAL_START, FINAL_END)
    is_unmodified_v1 = variant == "v1" and config.volatility_days == 0
    complexity_value = True if is_unmodified_v1 else (
        final_metrics["sharpe"] > v1_metrics["sharpe"]
        or final_metrics["max_drawdown_pct"] <= v1_metrics["max_drawdown_pct"] * 0.80
    )
    gates = {
        "cagr_above_2pct_cash": final_metrics["cagr_pct"] > 2,
        "max_drawdown_le_25pct": final_metrics["max_drawdown_pct"] <= 25,
        "sharpe_ge_0_50": final_metrics["sharpe"] >= 0.50,
        "calmar_ge_0_25": final_metrics["calmar"] >= 0.25,
        "three_x_cost_positive_cagr": stress["cost_3x"]["cagr_pct"] > 0,
        "extra_delay_positive_cagr": stress["one_more_trading_day_delay"]["cagr_pct"] > 0,
        "parameter_neighbors_2_of_3": neighbor_passes >= 2,
        "positive_rolling_12m_ge_55pct": rolling_gate,
        "delete_best_year_still_positive_cagr": delete_best_year["remaining_metrics"]["cagr_pct"] > 0,
        "delete_best_etf_still_positive_cagr": delete_best_etf["remaining_metrics"]["cagr_pct"] > 0,
        "complexity_adds_value_vs_v1": complexity_value,
    }
    payload = {
        "stage": "locked_final_test_once",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "data_sources": sources,
        "selection_lock": selection,
        "periods": {
            "research": [RESEARCH_START, RESEARCH_END],
            "validation": [VALIDATION_START, VALIDATION_END],
            "final": [FINAL_START, FINAL_END],
        },
        "final_candidate": serializable_result(candidate, FINAL_START, FINAL_END),
        "full_candidate_metrics": full_metrics,
        "cash_2pct_control": cash_control,
        "controls": controls,
        "stress": stress,
        "delete_best_year": delete_best_year,
        "delete_best_etf": delete_best_etf,
        "return_concentration": concentration,
        "market_regimes": market_regimes,
        "high_correlation_stress": correlation_stress,
        "current_10k_account_holding": current_holding,
        "gates": gates,
        "simulation_gate_passed": all(gates.values()),
    }
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    output = RESULTS_DIR / "final_summary.json"
    if output.exists():
        raise RuntimeError("Final test output already exists; rerunning is prohibited by the preregistered protocol")
    output.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({
        "output": str(output),
        "final_metrics": final_metrics,
        "gates": gates,
        "simulation_gate_passed": payload["simulation_gate_passed"],
    }, ensure_ascii=False, indent=2))
    return output


def capital_reset_audit() -> Path:
    """Mandated 10,000-CNY final-period audit; never overwrites the locked final result."""
    final_path = RESULTS_DIR / "final_summary.json"
    if not final_path.exists():
        raise RuntimeError("Locked final test must finish before the capital reset audit")
    output = RESULTS_DIR / "capital_reset_10k_audit.json"
    if output.exists():
        raise RuntimeError("Capital reset audit already exists; rerunning is prohibited")
    selection = json.loads((ROOT / "FINAL_SELECTION.json").read_text(encoding="utf-8"))
    variant = selection["variant"]
    config = StrategyConfig(**selection["config"])
    data, sources = load_data(FINAL_END)
    calendar = common_calendar(data, FINAL_END)
    definitions = [
        ("locked_candidate", selection["strategy_name"], variant, None, config),
        ("buyhold_510300", "沪深300ETF买入持有", "buyhold", "510300", config),
        ("buyhold_518880", "黄金ETF买入持有", "buyhold", "518880", config),
        ("equal", "ETF池等权月度再平衡", "equal", None, config),
        ("original_v1", "原始V1单资产双动量", "v1", None, StrategyConfig()),
    ]
    results = {}
    for key, name, tested_variant, code, tested_config in definitions:
        simulation = simulate(
            name, tested_variant, data, calendar,
            FINAL_START, FINAL_END, tested_config, POOL, buyhold_code=code,
        )
        ending_positions = {
            asset: int(shares)
            for asset, shares in simulation.positions.iloc[-1].items()
            if int(shares) > 0
        }
        results[key] = {
            "metrics": segment_metrics(simulation, FINAL_START, FINAL_END),
            "ending_equity_cny": round(float(simulation.equity.iloc[-1]), 2),
            "ending_cash_cny": round(float(simulation.equity.iloc[-1] * simulation.cash_ratio.iloc[-1]), 2),
            "ending_positions": ending_positions,
            "contribution_cny": {
                asset: round(float(value), 4)
                for asset, value in simulation.daily_contribution.sum().items()
            },
        }
    payload = {
        "stage": "post_final_mandated_10000_cny_capital_reset_audit",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "does_not_replace_locked_final_test": True,
        "parameters_changed": False,
        "period": [FINAL_START, FINAL_END],
        "initial_capital_cny": 10000,
        "data_sources": sources,
        "results": results,
    }
    output.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"output": str(output), "results": results}, ensure_ascii=False, indent=2))
    return output


def capital_reset_stress_audit() -> Path:
    """Costs, delay and neighbors for a fresh 10,000-CNY account in the final period."""
    if not (RESULTS_DIR / "capital_reset_10k_audit.json").exists():
        raise RuntimeError("Capital reset baseline must finish first")
    output = RESULTS_DIR / "capital_reset_10k_stress.json"
    if output.exists():
        raise RuntimeError("Capital reset stress audit already exists; rerunning is prohibited")
    selection = json.loads((ROOT / "FINAL_SELECTION.json").read_text(encoding="utf-8"))
    variant = selection["variant"]
    config = StrategyConfig(**selection["config"])
    data, sources = load_data(FINAL_END)
    calendar = common_calendar(data, FINAL_END)
    tests = {}
    for multiplier in (1.0, 2.0, 3.0):
        simulation = simulate(
            f"fresh 10k cost {multiplier}x", variant, data, calendar,
            FINAL_START, FINAL_END, config, POOL, cost_multiplier=multiplier,
        )
        tests[f"cost_{multiplier:.0f}x"] = segment_metrics(simulation, FINAL_START, FINAL_END)
    delayed = simulate(
        "fresh 10k extra delay", variant, data, calendar,
        FINAL_START, FINAL_END, config, POOL, execution_delay=1,
    )
    tests["one_more_trading_day_delay"] = segment_metrics(delayed, FINAL_START, FINAL_END)
    neighbor_configs = [
        replace(config, momentum_days=90, moving_average_days=180, correlation_days=90, correlation_cap=0.70),
        config,
        replace(config, momentum_days=150, moving_average_days=220, correlation_days=150, correlation_cap=0.80),
    ]
    tests["parameter_neighbors"] = []
    for neighbor in neighbor_configs:
        simulation = simulate(
            "fresh 10k neighbor", variant, data, calendar,
            FINAL_START, FINAL_END, neighbor, POOL,
        )
        tests["parameter_neighbors"].append({
            "config": neighbor.__dict__,
            "metrics": segment_metrics(simulation, FINAL_START, FINAL_END),
        })
    payload = {
        "stage": "post_final_mandated_10000_cny_stress_audit",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "parameters_changed": False,
        "period": [FINAL_START, FINAL_END],
        "initial_capital_cny": 10000,
        "data_sources": sources,
        "tests": tests,
    }
    output.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"output": str(output), "tests": tests}, ensure_ascii=False, indent=2))
    return output


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--stage", choices=("develop", "correction1", "correction2", "final", "capital10k", "capitalstress"), required=True)
    args = parser.parse_args()
    if args.stage == "develop":
        development()
    elif args.stage == "correction1":
        correction_round1()
    elif args.stage == "correction2":
        correction_round2()
    elif args.stage == "capital10k":
        capital_reset_audit()
    elif args.stage == "capitalstress":
        capital_reset_stress_audit()
    else:
        final()


if __name__ == "__main__":
    main()
