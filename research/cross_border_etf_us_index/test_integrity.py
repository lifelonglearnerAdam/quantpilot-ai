from __future__ import annotations

import unittest

try:
    from .integrity import verify
except ImportError:
    from integrity import verify


class CrossBorderIntegrityTests(unittest.TestCase):
    def test_protocol_is_locked_before_historical_returns(self) -> None:
        result = verify()
        self.assertTrue(result["passed"], result["errors"])
        self.assertFalse(result["historical_returns_viewed_before_lock"])
        self.assertEqual(result["locked_files_checked"], 5)


if __name__ == "__main__":
    unittest.main()

