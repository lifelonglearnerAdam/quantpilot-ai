from __future__ import annotations

import unittest

try:
    from .run_completion_audit import run
except ImportError:
    from run_completion_audit import run


class CompletionAuditTests(unittest.TestCase):
    def test_research_completes_with_negative_gate_and_no_private_leak(self) -> None:
        payload = run()
        self.assertEqual(payload["status"], "research_complete_gate_failed")
        self.assertFalse(payload["privacy_leaks"])
        self.assertFalse(payload["forward_observation_authorized"])
        self.assertFalse(payload["real_money_allowed"])


if __name__ == "__main__":
    unittest.main()
