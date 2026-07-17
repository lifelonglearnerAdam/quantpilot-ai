import unittest
from dataclasses import replace
from pathlib import Path

import numpy as np
import pandas as pd

from research_engine import StrategyConfig, eligible_assets, select_assets, simulate


def synthetic_frame(calendar: pd.DatetimeIndex, start_index: int = 0, drift: float = 0.0008, price: float = 10.0):
    values = []
    close = price
    for index, date in enumerate(calendar):
        if index < start_index:
            continue
        open_price = close
        close *= 1 + drift + np.sin(index / 17) * 0.001
        values.append({
            "date": date,
            "open": open_price,
            "close": close,
            "high": max(open_price, close) * 1.002,
            "low": min(open_price, close) * 0.998,
            "volume": 5_000_000.0,
            "amount": 80_000_000.0,
        })
    return pd.DataFrame(values).set_index("date")


class ResearchEngineTest(unittest.TestCase):
    def setUp(self):
        self.calendar = pd.bdate_range("2018-01-02", periods=750)
        self.data = {
            "510300": synthetic_frame(self.calendar, drift=0.0007, price=4.0),
            "510500": synthetic_frame(self.calendar, drift=0.0005, price=6.0),
            "510880": synthetic_frame(self.calendar, drift=0.0003, price=3.0),
            "159915": synthetic_frame(self.calendar, drift=0.0009, price=2.0),
            "518880": synthetic_frame(self.calendar, drift=0.0002, price=5.0),
        }
        self.config = StrategyConfig()

    def test_point_in_time_eligibility_excludes_recent_listing(self):
        data = dict(self.data)
        data["518880"] = synthetic_frame(self.calendar, start_index=200, drift=0.002, price=5.0)
        eligible = eligible_assets(data, self.calendar, 400, self.config, list(data))
        self.assertNotIn("518880", eligible)
        self.assertIn("159915", eligible)

    def test_future_prices_cannot_change_an_already_formed_signal(self):
        signal_index = 420
        original = select_assets("v1", self.data, self.calendar, signal_index, self.config, list(self.data))
        changed = {code: frame.copy() for code, frame in self.data.items()}
        future_dates = self.calendar[signal_index + 1 :]
        changed["510300"].loc[future_dates, ["open", "close", "high", "low"]] *= 100
        after_future_mutation = select_assets("v1", changed, self.calendar, signal_index, self.config, list(changed))
        self.assertEqual(original, after_future_mutation)

    def test_trade_signals_precede_execution_and_quantities_are_whole_lots(self):
        result = simulate(
            "synthetic v1",
            "v1",
            self.data,
            self.calendar,
            str(self.calendar[350].date()),
            str(self.calendar[-1].date()),
            self.config,
            list(self.data),
        )
        self.assertGreater(len(result.trades), 0)
        for trade in result.trades:
            self.assertLess(trade.signal_date, trade.date)
            self.assertEqual(trade.shares % 100, 0)
            self.assertGreaterEqual(trade.commission, 5.0)

    def test_one_lot_above_capital_remains_cash(self):
        expensive = {code: synthetic_frame(self.calendar, drift=0.0002, price=120.0) for code in self.data}
        result = simulate(
            "expensive buyhold",
            "buyhold",
            expensive,
            self.calendar,
            str(self.calendar[350].date()),
            str(self.calendar[500].date()),
            self.config,
            list(expensive),
            buyhold_code="510300",
        )
        self.assertEqual(int(result.positions["510300"].max()), 0)
        self.assertGreater(len(result.unavailable_orders), 0)
        self.assertAlmostEqual(float(result.cash_ratio.mean()), 1.0, places=6)

    def test_higher_cost_never_improves_same_buyhold_path(self):
        normal = simulate(
            "normal",
            "buyhold",
            self.data,
            self.calendar,
            str(self.calendar[350].date()),
            str(self.calendar[-1].date()),
            self.config,
            list(self.data),
            buyhold_code="510300",
            cost_multiplier=1,
        )
        stressed = simulate(
            "stressed",
            "buyhold",
            self.data,
            self.calendar,
            str(self.calendar[350].date()),
            str(self.calendar[-1].date()),
            replace(self.config),
            list(self.data),
            buyhold_code="510300",
            cost_multiplier=3,
        )
        self.assertLess(float(stressed.equity.iloc[-1]), float(normal.equity.iloc[-1]))

    def test_asset_contributions_reconcile_to_total_profit_and_loss(self):
        result = simulate(
            "reconcile",
            "v1",
            self.data,
            self.calendar,
            str(self.calendar[350].date()),
            str(self.calendar[-1].date()),
            self.config,
            list(self.data),
        )
        total_contribution = float(result.daily_contribution.sum().sum())
        total_profit = float(result.equity.iloc[-1] - self.config.initial_capital)
        self.assertAlmostEqual(total_contribution, total_profit, places=6)

    def test_joinquant_locked_v1_does_not_add_v3_rebalance_band(self):
        source = Path(__file__).with_name("joinquant_strategy.py").read_text(encoding="utf-8")
        self.assertNotIn("g.rebalance_band", source)
        self.assertIn("order_target(target_code, target_shares)", source)


if __name__ == "__main__":
    unittest.main()
