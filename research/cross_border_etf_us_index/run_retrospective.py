from __future__ import annotations

import csv
import json
import math
import statistics
from datetime import date
from pathlib import Path
from typing import Any

try:
    from .backtest_engine import (
        CostModel,
        benchmark_equity,
        direct_attribution,
        metrics,
        permute_returns,
        run_strategy,
    )
    from .integrity import verify
    from .run_data_quality import run as run_quality
except ImportError:
    from backtest_engine import CostModel, benchmark_equity, direct_attribution, metrics, permute_returns, run_strategy
    from integrity import verify
    from run_data_quality import run as run_quality


ROOT = Path(__file__).resolve().parent
PRIVATE_DIR = ROOT / "data" / "private"
SNAPSHOT_DIR = ROOT / "data" / "snapshots"
OUTPUT_JSON = ROOT / "RETROSPECTIVE_REPORT.json"
OUTPUT_MD = ROOT / "RETROSPECTIVE_REPORT.md"
ANTI_JSON = ROOT / "ANTI_OVERFIT_REPORT.json"
ANTI_MD = ROOT / "ANTI_OVERFIT_REPORT.md"
BEGINNER_MD = ROOT / "BEGINNER_REPORT.md"
GOLD_PATH = ROOT.parent.parent / "server" / "modules" / "market-research" / "snapshots" / "GOLD_ETF.csv"
GOLD_MANIFEST = ROOT.parent.parent / "server" / "modules" / "market-research" / "snapshots" / "manifest.json"

SELECTED_CODES = {"S&P 500": "513650", "NASDAQ-100": "513100"}
COMMON_START = "2023-04-04"
INITIAL_CAPITAL = 10_000.0


def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def dump_json(path: Path, payload: Any) -> None:
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def carrier_rows(code: str) -> dict[str, dict[str, float]]:
    history = load_json(PRIVATE_DIR / "carrier_history.json")[code]["adjusted_prices"]
    return {
        str(row["date"]): {
            "open": float(row["open"]),
            "close": float(row["close"]),
            "amount_cny": float(row.get("amount_cny") or 0),
        }
        for row in history
    }


def benchmark_rows(symbol: str) -> dict[str, dict[str, float]]:
    history = load_json(PRIVATE_DIR / "benchmark_history.json")[symbol]
    return {
        str(row["date"]): {
            "open": float(row["close"]),
            "close": float(row["close"]),
            "adjusted_close": float(row["adjusted_close"]),
        }
        for row in history
        if row.get("adjusted_close") is not None
    }


def gold_rows() -> tuple[dict[str, dict[str, float]], dict[str, object]]:
    rows: dict[str, dict[str, float]] = {}
    with GOLD_PATH.open(encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            rows[str(row["date"])] = {
                "open": float(row["open"]),
                "close": float(row["close"]),
                "adjusted_close": float(row["close"]),
            }
    manifest = load_json(GOLD_MANIFEST)["symbols"]["GOLD_ETF"]
    return rows, {
        "symbol": "518880",
        "source_url": manifest["sourceUrl"],
        "file": str(GOLD_PATH.relative_to(ROOT.parent.parent)).replace("\\", "/"),
        "sha256": manifest["sha256"],
        "role": "cross-asset benchmark; not a strategy structure and no equity-fundamental score",
    }


def cash_equity(dates: list[str]) -> list[dict[str, object]]:
    return [{"date": day, "equity": INITIAL_CAPITAL} for day in dates]


def annual_window_dates(dates: list[str], years: int = 3) -> list[tuple[str, str]]:
    # Use the first trading day on/after the same calendar date in successive years.
    starts = []
    seen_years = set()
    for day in dates:
        year = date.fromisoformat(day).year
        if year in seen_years:
            continue
        seen_years.add(year)
        starts.append(day)
    windows = []
    for start in starts:
        limit = date.fromisoformat(start).replace(year=date.fromisoformat(start).year + years)
        available = [day for day in dates if date.fromisoformat(day) >= limit]
        if available:
            windows.append((start, available[0]))
    return windows


def slice_metrics(equity: list[dict[str, object]], start: str, end: str) -> dict[str, object]:
    sliced = [item for item in equity if start <= str(item["date"]) <= end]
    if not sliced:
        return metrics([])
    initial = float(sliced[0]["equity"])
    normalized = [{"date": item["date"], "equity": float(item["equity"]) / initial * INITIAL_CAPITAL} for item in sliced]
    return metrics(normalized, INITIAL_CAPITAL)


def best_year_positive_profit_share(equity: list[dict[str, object]]) -> dict[str, object]:
    year_ends: dict[str, float] = {}
    for item in equity:
        year_ends[str(item["date"])[:4]] = float(item["equity"])
    previous = INITIAL_CAPITAL
    profits = {}
    for year, ending in sorted(year_ends.items()):
        profits[year] = ending - previous
        previous = ending
    positive = {year: value for year, value in profits.items() if value > 0}
    total = sum(positive.values())
    return {
        "year_profit_cny": profits,
        "best_year_positive_profit_share": max(positive.values()) / total if total else None,
    }


def carrier_profit_concentration(
    run: dict[str, object], assets: dict[str, dict[str, dict[str, float]]]
) -> dict[str, object]:
    profit = {code: 0.0 for code in assets}
    for trade in run["trades"]:
        code = str(trade["code"])
        if trade["side"] == "buy":
            profit[code] -= float(trade["gross_notional"]) + float(trade["commission"])
        else:
            profit[code] += float(trade["gross_notional"]) - float(trade["commission"])
    last = run["equity"][-1]
    for code, shares in last["holdings"].items():
        profit[code] += int(shares) * assets[code][str(last["date"])]["close"]
    positive = {code: value for code, value in profit.items() if value > 0}
    total = sum(positive.values())
    return {
        "carrier_profit_cny": profit,
        "best_carrier_positive_profit_share": max(positive.values()) / total if total else None,
        "reconciled_total_profit_cny": sum(profit.values()),
    }


def run_diagnostics() -> tuple[dict[str, object], dict[str, object]]:
    lock = verify()
    if not lock["passed"]:
        raise RuntimeError(f"research lock failed: {lock['errors']}")
    quality, selection = run_quality()
    if not quality["quality_gate"]["historical_price_only_research_authorized"]:
        raise RuntimeError("price-only research data gate did not pass")
    sp500 = carrier_rows(SELECTED_CODES["S&P 500"])
    nasdaq = carrier_rows(SELECTED_CODES["NASDAQ-100"])
    assets = {"513650": sp500, "513100": nasdaq}
    common = sorted(set(sp500) & set(nasdaq))
    common = [day for day in common if day >= COMMON_START]
    codes = ("513650", "513100")
    strategy_runs: dict[str, object] = {}
    for strategy in ("X1", "X2", "X3"):
        result = run_strategy(strategy, assets, codes, start_date=COMMON_START, initial_capital=INITIAL_CAPITAL)
        result["metrics"] = metrics(result["equity"], INITIAL_CAPITAL)
        strategy_runs[strategy] = result
    buy_hold_nasdaq = run_strategy("X1", {"513100": nasdaq, "513650": sp500}, ("513100", "513650"), start_date=COMMON_START, initial_capital=INITIAL_CAPITAL)
    buy_hold_nasdaq["metrics"] = metrics(buy_hold_nasdaq["equity"], INITIAL_CAPITAL)

    benchmarks: dict[str, object] = {"现金": {"equity": cash_equity(common), "metrics": metrics(cash_equity(common))}}
    for symbol in ("QQQ", "SPY", "VOO", "QQQM"):
        usd = benchmark_rows(symbol)
        fx = benchmark_rows("CNY=X")
        equity = benchmark_equity(usd, fx, common, INITIAL_CAPITAL)
        benchmarks[symbol + "_CNY"] = {
            "equity": equity,
            "metrics": metrics(equity, INITIAL_CAPITAL),
            "usd_cny_attribution": direct_attribution(equity),
            "currency": "CNY after USD/CNY conversion",
        }
    gold, gold_manifest = gold_rows()
    gold_equity = benchmark_equity(gold, {day: {"close": 1.0} for day in common}, common, INITIAL_CAPITAL)
    benchmarks["518880黄金ETF"] = {
        "equity": gold_equity,
        "metrics": metrics(gold_equity, INITIAL_CAPITAL),
        "data_manifest": gold_manifest,
        "currency": "CNY",
    }
    buy_hold_sp = strategy_runs["X1"]
    benchmarks["513650标普500ETF买入持有"] = {"equity": buy_hold_sp["equity"], "metrics": buy_hold_sp["metrics"]}
    benchmarks["513100纳指ETF买入持有"] = {"equity": buy_hold_nasdaq["equity"], "metrics": buy_hold_nasdaq["metrics"]}

    windows = annual_window_dates(common, 3)
    rolling: dict[str, object] = {"window_count": len(windows), "windows": []}
    for start, end in windows:
        window_item: dict[str, object] = {"start": start, "end": end, "strategies": {}}
        for strategy in ("X1", "X2", "X3"):
            run = run_strategy(strategy, assets, codes, start_date=start, end_date=end, initial_capital=INITIAL_CAPITAL)
            window_item["strategies"][strategy] = {
                "reset_to_10k": metrics(run["equity"], INITIAL_CAPITAL),
                "trade_count": run["completed_trade_count"],
                "average_idle_cash_cny": run["idle_cash_average_cny"],
            }
        rolling["windows"].append(window_item)

    policy = {
        "X1": {"action": "cash", "reason": "premium gate cannot be evaluated without time-aligned IOPV"},
        "X2": {"action": "cash", "reason": "premium gate cannot be evaluated without time-aligned IOPV"},
        "X3": {"action": "cash", "reason": "premium gate cannot be evaluated without time-aligned IOPV"},
    }
    report = {
        "schema_version": "1.0",
        "generated_at": quality["generated_at"],
        "research_lock": lock,
        "data_quality_status": quality["quality_gate"],
        "selected_codes": SELECTED_CODES,
        "evaluation": {
            "mode": "diagnostic_price_only",
            "start": common[0] if common else None,
            "end": common[-1] if common else None,
            "common_trading_days": len(common),
            "initial_capital_cny": INITIAL_CAPITAL,
            "cost_model": {
                "commission_rate": 0.0003,
                "minimum_commission_cny": 5.0,
                "one_way_slippage": 0.001,
                "fund_expenses_deducted_again": False,
            },
            "execution": "100-share lots; sells before buys; unfilled residual stays cash",
            "premium_gate_applied": False,
            "interpretation": "The following is a counterfactual price-only diagnostic. It is not a premium-aware backtest or purchase instruction.",
        },
        "policy_compliant_action": policy,
        "diagnostic_strategies": {
            strategy: {
                "metrics": result["metrics"],
                "trade_count": result["completed_trade_count"],
                "average_idle_cash_cny": result["idle_cash_average_cny"],
                "commission_cny": result["total_commission_cny"],
                "slippage_cost_cny": result["total_slippage_cost_cny"],
                "turnover_cny": result["turnover_cny"],
            }
            for strategy, result in strategy_runs.items()
        },
        "profit_concentration": {
            "X2_year": best_year_positive_profit_share(strategy_runs["X2"]["equity"]),
            "X2_carrier": carrier_profit_concentration(strategy_runs["X2"], assets),
        },
        "buy_hold_diagnostics": {"513100": buy_hold_nasdaq["metrics"], "513650": buy_hold_sp["metrics"]},
        "benchmarks": {
            key: {k: value for k, value in item.items() if k != "equity"}
            for key, item in benchmarks.items()
        },
        "rolling_three_year": rolling,
        "anti_overfit_reference": "ANTI_OVERFIT_REPORT.json",
        "forward_observation_authorized": False,
        "real_money_allowed": False,
    }

    # Frozen perturbations, recorded without using their outcome to change the selected structure.
    trial_results: dict[str, object] = {}
    for strategy in ("X1", "X2", "X3"):
        base = strategy_runs[strategy]["metrics"]
        for label, cost, delay, ma in (
            ("cost_2x", CostModel(0.0006, 5.0, 0.002), 0, 200),
            ("cost_3x", CostModel(0.0009, 5.0, 0.003), 0, 200),
            ("delay_1d", CostModel(), 1, 200),
            ("ma_180", CostModel(), 0, 180),
            ("ma_220", CostModel(), 0, 220),
        ):
            run = run_strategy(strategy, assets, codes, start_date=COMMON_START, initial_capital=INITIAL_CAPITAL, cost=cost, delay_days=delay, moving_average_days=ma)
            trial_results[f"{strategy}:{label}"] = metrics(run["equity"], INITIAL_CAPITAL)
    trial_results["premium_threshold_1pct"] = {"status": "blocked", "reason": "IOPV unavailable"}
    trial_results["premium_threshold_3pct"] = {"status": "blocked", "reason": "IOPV unavailable"}
    trial_results["replace_nasdaq_with_513300"] = metrics(run_strategy("X2", {"513650": sp500, "513300": carrier_rows("513300")}, ("513650", "513300"), start_date="2023-04-04", initial_capital=INITIAL_CAPITAL)["equity"], INITIAL_CAPITAL)
    trial_results["replace_sp500_with_513500"] = metrics(run_strategy("X2", {"513500": carrier_rows("513500"), "513100": nasdaq}, ("513500", "513100"), start_date="2023-04-04", initial_capital=INITIAL_CAPITAL)["equity"], INITIAL_CAPITAL)

    actual_sharpe = strategy_runs["X3"]["metrics"].get("sharpe")
    permutation_sharpes = []
    noise_sharpes = []
    for seed in range(100):
        perm_assets = {"513650": permute_returns(sp500, seed + 1), "513100": permute_returns(nasdaq, seed + 10_001)}
        perm = run_strategy("X3", perm_assets, codes, start_date=COMMON_START, initial_capital=INITIAL_CAPITAL)
        if perm["equity"]:
            permutation_sharpes.append(metrics(perm["equity"], INITIAL_CAPITAL).get("sharpe"))
        noise_assets = {"513650": permute_returns(sp500, seed + 20_001, noise=True), "513100": permute_returns(nasdaq, seed + 30_001, noise=True)}
        noise = run_strategy("X3", noise_assets, codes, start_date=COMMON_START, initial_capital=INITIAL_CAPITAL)
        if noise["equity"]:
            noise_sharpes.append(metrics(noise["equity"], INITIAL_CAPITAL).get("sharpe"))
    permutation_sharpes = [float(value) for value in permutation_sharpes if value is not None]
    noise_sharpes = [float(value) for value in noise_sharpes if value is not None]
    anti = {
        "schema_version": "1.0",
        "generated_at": report["generated_at"],
        "research_lock_passed": True,
        "frozen_structure_count": 3,
        "parameter_search_used_to_select_structure": False,
        "rolling_three_year_window_count": rolling["window_count"],
        "required_rolling_window_count": 3,
        "trial_count_including_perturbations": 3 + len(trial_results) + len(permutation_sharpes) + len(noise_sharpes),
        "perturbation_results": trial_results,
        "null_tests": {
            "permutation_count": len(permutation_sharpes),
            "white_noise_count": len(noise_sharpes),
            "actual_x3_sharpe": actual_sharpe,
            "permutation_sharpe_p_value": (1 + sum(value >= actual_sharpe for value in permutation_sharpes)) / (1 + len(permutation_sharpes)) if actual_sharpe is not None and permutation_sharpes else None,
            "white_noise_sharpe_p_value": (1 + sum(value >= actual_sharpe for value in noise_sharpes)) / (1 + len(noise_sharpes)) if actual_sharpe is not None and noise_sharpes else None,
            "multiple_testing_adjustment": "p-values are descriptive and retain all 200 null trials; no significance claim is made",
        },
        "concentration_tests": report["profit_concentration"],
        "gate": {
            "status": "fail_insufficient_evidence",
            "reasons": [
                "only one complete three-year window is available because selected 513650 began in 2023",
                "exact IOPV/premium-aware validation is unavailable",
                "all return figures are counterfactual price-only diagnostics",
            ],
            "forward_observation_authorized": False,
            "real_money_allowed": False,
        },
    }
    beginner = {
        "report_date": quality["as_of"],
        "headline": "当前严格规则的动作是现金；价格诊断不足以证明能稳定跑赢黄金或低费率美股ETF。",
        "what_was_done": "用事前选出的513650（标普500）和513100（纳指100），按1万元、100份整手、万三佣金、最低5元、单边0.1%滑点做了纯价格诊断；基金内部管理费已经包含在净值和市场价格中，没有重复扣。",
        "what_is_reliable": [
            "候选身份、价格覆盖、净值覆盖和官方溢价风险公告的审计结果。",
            "手续费、整手和现金残留对模拟结果的影响。",
            "与QQQ、VOO、SPY、QQQM、黄金ETF和现金的同区间对照。",
        ],
        "what_is_not_proven": [
            "没有精确IOPV，不能知道某次买入是否低于2%溢价。",
            "只有一个完整三年滚动窗口，不能称为跨环境稳定。",
            "历史收益不代表未来，不允许直接连接真钱。",
        ],
        "anti_overfit": "反过拟合门禁未通过：窗口数不足且逐时溢价数据缺失；200次随机/白噪声试验只用于泼冷水，不能把一个漂亮结果变成结论。",
        "current_action": "现金，等待可靠的逐时IOPV、更多前向模拟观察和人工确认。",
        "real_money_allowed": False,
    }
    report["perturbations"] = trial_results
    report["null_test_summary"] = anti["null_tests"]
    dump_json(OUTPUT_JSON, report)
    dump_json(ANTI_JSON, anti)
    OUTPUT_MD.write_text(render_report_md(report, anti), encoding="utf-8")
    ANTI_MD.write_text(render_anti_md(anti), encoding="utf-8")
    BEGINNER_MD.write_text(render_beginner_md(beginner, report), encoding="utf-8")
    return report, anti


def render_report_md(report: dict[str, object], anti: dict[str, object]) -> str:
    lines = [
        "# 跨境ETF纯价格回顾报告",
        "",
        "## 先看结论",
        "",
        "本报告不是溢价择时回测。由于没有逐时 IOPV，协议要求的 2% 买入门禁无法计算，严格动作仍为现金；以下 X1/X2/X3 只是明确标注为诊断的‘假设忽略溢价门禁’价格回顾。",
        "",
        f"共同区间：{report['evaluation']['start']} 至 {report['evaluation']['end']}，{report['evaluation']['common_trading_days']} 个交易日；初始资金：1万元。",
        "",
        "## 成本口径",
        "",
        "100份整手、万三佣金、最低5元、买卖各0.1%滑点，卖出后再买入，不能成交的零头留现金。基金管理费、托管费、指数许可费已经包含在基金净值/市场价格，不重复扣除。",
        "",
        "## 诊断结果",
        "",
        "| 方案 | 期末金额 | 累计收益 | 年化波动 | 最大回撤 | Sharpe | 交易笔数 | 平均现金 |",
        "|---|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for name, result in report["diagnostic_strategies"].items():
        m = result["metrics"]
        lines.append(f"| {name}（纯价格诊断） | ¥{m['ending_value']:,.0f} | {m['total_return']:.1%} | {m['annualized_volatility']:.1%} | {m['max_drawdown']:.1%} | {m['sharpe']:.2f} | {result['trade_count']} | ¥{result['average_idle_cash_cny']:,.0f} |" if m['sharpe'] is not None else f"| {name}（纯价格诊断） | ¥{m['ending_value']:,.0f} | {m['total_return']:.1%} | {m['annualized_volatility']:.1%} | {m['max_drawdown']:.1%} | 无 | {result['trade_count']} | ¥{result['average_idle_cash_cny']:,.0f} |")
    for name, result in report["benchmarks"].items():
        if name == "现金":
            continue
        m = result.get("metrics") or {}
        if m.get("ending_value") is not None:
            lines.append(f"| {name}（基准） | ¥{m['ending_value']:,.0f} | {m['total_return']:.1%} | {m['annualized_volatility']:.1%} | {m['max_drawdown']:.1%} | {m['sharpe']:.2f} | - | - |" if m.get("sharpe") is not None else f"| {name}（基准） | ¥{m['ending_value']:,.0f} | {m['total_return']:.1%} | {m['annualized_volatility']:.1%} | {m['max_drawdown']:.1%} | 无 | - | - |")
    lines += [
        "",
        "## 反过拟合门禁",
        "",
        f"- 三年滚动窗口：{anti['rolling_three_year_window_count']} 个，要求至少 {anti['required_rolling_window_count']} 个。",
        f"- 随机置换：{anti['null_tests']['permutation_count']} 次；白噪声：{anti['null_tests']['white_noise_count']} 次。",
        "- 结构没有根据回顾收益重新挑选；成本、延迟和均线扰动全部留痕。",
        "- 结论：证据不足，不能授权未来观察，更不能授权真钱。",
        "",
        "## 汇率归因",
        "",
        "QQQ、SPY、VOO、QQQM 用美元调整收盘价，再乘 USD/CNY；报告把美元资产收益、汇率收益和交互项分开，不能把汇率贡献冒充策略能力。",
        "",
        "数据说明：Yahoo 行情是第三方比较源；境内 QDII 的逐时 IOPV 和份额折算仍是缺口。",
    ]
    return "\n".join(lines) + "\n"


def render_anti_md(anti: dict[str, object]) -> str:
    n = anti["null_tests"]
    return "\n".join([
        "# 反过拟合审计",
        "",
        "结论：`fail_insufficient_evidence`。不是收益不够漂亮，而是可验证证据不够。",
        "",
        f"- 冻结结构：{anti['frozen_structure_count']} 个；未用回顾收益挑结构：是。",
        f"- 三年滚动窗：{anti['rolling_three_year_window_count']}/{anti['required_rolling_window_count']}。",
        f"- 总试验记录数：{anti['trial_count_including_perturbations']}。",
        f"- 置换 {n['permutation_count']} 次，白噪声 {n['white_noise_count']} 次；p值只作描述，不宣称显著。",
        "- IOPV 缺失使溢价门禁和历史溢价择时无法验证。",
        "- 当前 `forward_observation_authorized=false`、`real_money_allowed=false`。",
        "",
        "所有扰动结果保存在同目录 JSON，未因结果好坏修改冻结协议。",
        "",
    ])


def render_beginner_md(beginner: dict[str, object], report: dict[str, object]) -> str:
    lines = ["# 给新手的跨境ETF研究结论", "", beginner["headline"], "", "## 做了什么", "", beginner["what_was_done"], "", "## 可以相信什么", ""]
    lines.extend(f"- {item}" for item in beginner["what_is_reliable"])
    lines += ["", "## 还不能相信什么", ""]
    lines.extend(f"- {item}" for item in beginner["what_is_not_proven"])
    lines += ["", "## 反过拟合", "", beginner["anti_overfit"], "", "## 当前动作", "", beginner["current_action"], "", "明确提示：这不是投资建议，真钱开关保持关闭。", ""]
    return "\n".join(lines)


if __name__ == "__main__":
    report, anti = run_diagnostics()
    print(json.dumps({"common_days": report["evaluation"]["common_trading_days"], "window_count": report["rolling_three_year"]["window_count"], "anti_overfit": anti["gate"]["status"], "real_money_allowed": False}, ensure_ascii=False))
