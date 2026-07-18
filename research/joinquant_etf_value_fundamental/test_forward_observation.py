from __future__ import annotations

import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

try:
    from .forward_observation import append_event, build_status, verify_append_only_log
except ImportError:
    from forward_observation import append_event, build_status, verify_append_only_log


class ForwardObservationTests(unittest.TestCase):
    def test_failed_historical_gate_never_starts_log(self) -> None:
        status = build_status(
            {"research_lock": {"passed": True}, "historical_value_backtest_authorized": False},
            {"forward_gate_passed": False},
            {"performance_metrics_generated": False},
            {"passed": False},
            gate_sha256="a" * 64,
            gate_hash_verified=True,
        )
        self.assertFalse(status["forward_observation_authorized"])
        self.assertFalse(status["log_started"])
        self.assertEqual(status["log_entries"], 0)
        self.assertFalse(status["simulation_account_created"])
        self.assertFalse(status["real_money_allowed"])

    def test_closed_gate_refuses_first_event(self) -> None:
        with TemporaryDirectory() as directory:
            path = Path(directory) / "forward.ndjson"
            with self.assertRaises(PermissionError):
                append_event(
                    path,
                    {"type": "decision"},
                    forward_observation_authorized=False,
                    gate_sha256="a" * 64,
                )
            self.assertFalse(path.exists())

    def test_authorized_events_form_verifiable_hash_chain(self) -> None:
        with TemporaryDirectory() as directory:
            path = Path(directory) / "forward.ndjson"
            first = append_event(
                path,
                {"type": "decision", "value": 1},
                forward_observation_authorized=True,
                gate_sha256="a" * 64,
            )
            second = append_event(
                path,
                {"type": "decision", "value": 2},
                forward_observation_authorized=True,
                gate_sha256="a" * 64,
            )
            self.assertEqual(second["previous_hash"], first["record_hash"])
            verification = verify_append_only_log(path)
            self.assertTrue(verification["passed"])
            self.assertEqual(verification["entries"], 2)

    def test_tampering_is_detected_and_blocks_next_append(self) -> None:
        with TemporaryDirectory() as directory:
            path = Path(directory) / "forward.ndjson"
            append_event(
                path,
                {"type": "decision", "value": 1},
                forward_observation_authorized=True,
                gate_sha256="a" * 64,
            )
            record = json.loads(path.read_text(encoding="utf-8"))
            record["event"]["value"] = 99
            path.write_text(json.dumps(record) + "\n", encoding="utf-8")
            self.assertFalse(verify_append_only_log(path)["passed"])
            with self.assertRaises(RuntimeError):
                append_event(
                    path,
                    {"type": "decision", "value": 2},
                    forward_observation_authorized=True,
                    gate_sha256="a" * 64,
                )


if __name__ == "__main__":
    unittest.main()

