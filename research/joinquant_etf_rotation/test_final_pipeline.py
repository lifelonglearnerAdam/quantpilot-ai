import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import pandas as pd

import run_research
from research_engine import ETF_META, StrategyConfig


def synthetic_market():
    calendar = pd.bdate_range("2012-01-02", "2026-07-17")
    data = {}
    for asset_index, code in enumerate(ETF_META):
        close = 3.0 + asset_index
        rows = []
        for index, date in enumerate(calendar):
            open_price = close
            cycle = np.sin((index + asset_index * 13) / (31 + asset_index * 3)) * 0.002
            close *= 1 + 0.00025 + asset_index * 0.00003 + cycle
            rows.append({
                "date": date,
                "open": open_price,
                "close": close,
                "high": max(open_price, close) * 1.003,
                "low": min(open_price, close) * 0.997,
                "volume": 8_000_000.0,
                "amount": 100_000_000.0,
            })
        data[code] = pd.DataFrame(rows).set_index("date")
    return data, calendar


class FinalPipelineTest(unittest.TestCase):
    def test_final_pipeline_writes_once_and_contains_all_stress_sections(self):
        data, calendar = synthetic_market()
        config = StrategyConfig(volatility_days=20, volatility_cap=0.35)
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            results = root / "results"
            lock = {
                "variant": "v1",
                "strategy_name": "synthetic locked candidate",
                "config": config.__dict__,
            }
            (root / "FINAL_SELECTION.json").write_text(json.dumps(lock), encoding="utf-8")
            with (
                patch.object(run_research, "ROOT", root),
                patch.object(run_research, "RESULTS_DIR", results),
                patch.object(run_research, "load_data", return_value=(data, {code: "synthetic://unit-test" for code in data})),
                patch.object(run_research, "common_calendar", return_value=calendar),
            ):
                output = run_research.final()
                payload = json.loads(output.read_text(encoding="utf-8"))
                self.assertEqual(payload["stage"], "locked_final_test_once")
                self.assertIn("delete_best_year", payload)
                self.assertIn("delete_best_etf", payload)
                self.assertIn("market_regimes", payload)
                self.assertIn("high_correlation_stress", payload)
                self.assertIn("current_10k_account_holding", payload)
                self.assertIn("parameter_neighbors", payload["stress"])
                self.assertTrue(all(shares % 100 == 0 for shares in payload["current_10k_account_holding"]["positions"].values()))
                with self.assertRaisesRegex(RuntimeError, "already exists"):
                    run_research.final()


if __name__ == "__main__":
    unittest.main()
