from __future__ import annotations

import unittest

try:
    from .download_benchmark_evidence import SYMBOLS
except ImportError:
    from download_benchmark_evidence import SYMBOLS


class BenchmarkEvidenceTests(unittest.TestCase):
    def test_benchmarks_cover_indices_low_fee_comparators_and_fx(self) -> None:
        self.assertEqual(set(SYMBOLS), {"QQQ", "SPY", "VOO", "QQQM", "CNY=X"})


if __name__ == "__main__":
    unittest.main()

