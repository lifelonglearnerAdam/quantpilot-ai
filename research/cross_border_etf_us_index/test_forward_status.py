from __future__ import annotations

import unittest

try:
    from .run_forward_status import run
except ImportError:
    from run_forward_status import run


class ForwardStatusTests(unittest.TestCase):
    def test_forward_gate_is_fail_closed_and_no_log_is_created(self) -> None:
        payload = run()
        self.assertEqual(payload["status"], "not_authorized")
        self.assertIn("historical_nav_iopv_coverage", payload["failed_checks"])
        self.assertEqual(payload["forward_observation"]["future_log_entries"], 0)
        self.assertFalse(payload["real_money_allowed"])


if __name__ == "__main__":
    unittest.main()
