import unittest
from dataclasses import replace
from datetime import date

from execution import plan_initial_allocation
from fundamental_aggregator import aggregate_etf, constituent_pillars, score_cross_section, weighted_median
from models import ConstituentWeight, FundamentalObservation, IndustryAccounting
from structures import CASH, GOLD, TrendSignal, decide_f1, decide_f2, decide_f3, needs_rebalance


def observation(code: str, profit=100.0, cash=120.0, scale=1.0, industry=IndustryAccounting.INDUSTRIAL):
    metrics = {
        "net_profit_parent": profit,
        "equity_parent": 1000.0,
        "operating_cash_flow": cash,
        "market_cap_cny": 2000.0,
        "total_assets": 2000.0,
        "total_liabilities": 800.0,
        "ebit": 180.0,
        "interest_expense": 20.0,
        "positive_profit_year_ratio": 1.0,
        "profit_cash_stability": 0.8,
    }
    if industry != IndustryAccounting.INDUSTRIAL:
        metrics["capital_adequacy_ratio"] = 0.14
    return FundamentalObservation(
        code=code,
        report_period=date(2025, 12, 31),
        report_type="annual",
        first_announcement_date=date(2026, 3, 20),
        announcement_date=date(2026, 3, 20),
        available_date=date(2026, 3, 23),
        revision=0,
        currency="CNY",
        unit_scale=scale,
        statement_scope="consolidated",
        industry_accounting=industry,
        metrics=metrics,
        source_url="https://official.example/report.pdf",
        source_sha256="b" * 64,
        industry_code="finance" if industry != IndustryAccounting.INDUSTRIAL else "industry",
    )


def snapshot(etf: str, observations, weights=(0.5, 0.5)):
    codes = list(observations)
    constituents = [
        ConstituentWeight("INDEX", code, date(2026, 1, 1), weight, "official", "2026-07-17")
        for code, weight in zip(codes, weights)
    ]
    return aggregate_etf(etf, "INDEX", date(2026, 7, 17), constituents, observations)


class FundamentalStructuresTest(unittest.TestCase):
    def test_weighted_median_is_not_dominated_by_small_outlier(self):
        self.assertEqual(weighted_median([(1, 0.6), (1000, 0.01), (2, 0.39)]), 1)

    def test_unit_conversion_produces_same_ratios(self):
        unit_one = constituent_pillars(observation("A", scale=1.0))
        unit_ten_thousand = constituent_pillars(observation("B", profit=0.01, cash=0.012, scale=10_000.0))
        self.assertAlmostEqual(unit_one["value"]["earnings_yield"], unit_ten_thousand["value"]["earnings_yield"])
        self.assertAlmostEqual(unit_one["quality"]["cash_to_profit"], unit_ten_thousand["quality"]["cash_to_profit"])

    def test_negative_profit_never_gets_earnings_yield(self):
        pillars = constituent_pillars(observation("A", profit=-100))
        self.assertNotIn("earnings_yield", pillars["value"])
        self.assertNotIn("cash_to_profit", pillars["quality"])

    def test_bank_uses_capital_adequacy_not_industrial_debt_formula(self):
        pillars = constituent_pillars(observation("BANK", industry=IndustryAccounting.BANK))
        self.assertIn("capital_adequacy_ratio", pillars["safety"])
        self.assertNotIn("interest_coverage", pillars["safety"])

    def test_missing_weight_above_twenty_percent_fails_closed(self):
        result = snapshot("510300", {"A": observation("A")}, weights=(0.79,))
        self.assertFalse(result.eligible)
        self.assertLess(result.coverage_weight, 0.8)

    def test_f1_f2_and_f3_are_distinct_and_hold_no_more_than_two_assets(self):
        first = snapshot("510300", {"A": observation("A"), "B": observation("B")})
        second_observations = {"C": observation("C", profit=160), "D": observation("D", profit=140)}
        second = snapshot("510500", second_observations)
        trends = {
            "510300": TrendSignal("510300", True, 0.10),
            "510500": TrendSignal("510500", True, 0.20),
            GOLD: TrendSignal(GOLD, True, 0.12),
        }
        self.assertEqual(decide_f1([first, second], trends).weights, {"510500": 1.0})
        f2 = decide_f2([first, second], trends)
        self.assertIn(next(code for code in f2.weights if code != CASH), {"510300", "510500"})
        f3 = decide_f3([first, second], trends)
        self.assertEqual(sum(f3.weights.values()), 1.0)
        self.assertEqual(f3.weights[GOLD], 0.25)
        self.assertLessEqual(len([code for code in f3.weights if code != CASH]), 2)

    def test_no_fundamental_coverage_fails_closed_but_gold_is_asset_specific(self):
        ineligible = replace(snapshot("510300", {"A": observation("A"), "B": observation("B")}), eligible=False)
        trends = {"510300": TrendSignal("510300", True, 0.2), GOLD: TrendSignal(GOLD, True, 0.1)}
        self.assertEqual(decide_f1([ineligible], trends).weights, {CASH: 1.0})
        self.assertEqual(decide_f2([ineligible], trends).weights, {CASH: 1.0})
        self.assertEqual(decide_f3([ineligible], trends).weights, {GOLD: 0.25, CASH: 0.75})

    def test_whole_lot_minimum_commission_and_idle_cash(self):
        allocation = plan_initial_allocation(10_000, {"510300": 0.5, GOLD: 0.25, CASH: 0.25}, {"510300": 4.5, GOLD: 8.3})
        self.assertEqual(len(allocation.orders), 2)
        self.assertTrue(all(order.shares % 100 == 0 for order in allocation.orders))
        self.assertTrue(all(order.commission >= 5 for order in allocation.orders))
        self.assertGreater(allocation.ending_cash, 0)

    def test_one_lot_above_budget_is_unavailable(self):
        allocation = plan_initial_allocation(10_000, {"EXPENSIVE": 1.0}, {"EXPENSIVE": 120.0})
        self.assertEqual(allocation.orders, ())
        self.assertEqual(allocation.ending_cash, 10_000)
        self.assertTrue(allocation.unavailable)

    def test_rebalance_band_skips_small_differences(self):
        self.assertFalse(needs_rebalance({"510300": 0.54, CASH: 0.46}, {"510300": 0.50, CASH: 0.50}))
        self.assertTrue(needs_rebalance({"510300": 0.70, CASH: 0.30}, {"510300": 0.50, CASH: 0.50}))


if __name__ == "__main__":
    unittest.main()
