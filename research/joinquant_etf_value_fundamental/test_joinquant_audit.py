from __future__ import annotations

import unittest

import pandas as pd

try:
    from .audit_joinquant_public_docs import clean_html, method_excerpt
    from .joinquant_point_in_time_probe import audit_weight_frame
except ImportError:
    from audit_joinquant_public_docs import clean_html, method_excerpt
    from joinquant_point_in_time_probe import audit_weight_frame


class JoinQuantPublicDocumentationTests(unittest.TestCase):
    def test_extracts_method_group(self) -> None:
        content = (
            '<div class="group"><label><span id = "get_index_weights"></span>'
            'get_index_weights</label><article>monthly nearest date</article></div>'
            '<div class="group"><label>next</label></div>'
        )
        self.assertEqual(
            method_excerpt(content, "get_index_weights"),
            "get_index_weights monthly nearest date",
        )

    def test_clean_html_decodes_structured_text(self) -> None:
        self.assertEqual(clean_html("<p>A &amp; B</p><code>x()</code>"), "A & B x()")


class JoinQuantPointInTimeGuardTests(unittest.TestCase):
    def test_rejects_nearest_future_snapshot(self) -> None:
        weights = pd.DataFrame({
            "date": ["2020-07-01", "2020-07-01"],
            "weight": [60.0, 40.0],
        }, index=["000001.XSHE", "600000.XSHG"])
        result = audit_weight_frame(
            "000300.XSHG",
            "2020-06-30",
            weights,
            ["000001.XSHE", "600000.XSHG"],
        )
        self.assertFalse(result["passed"])
        self.assertIn("future weight snapshot", result["errors"][0])

    def test_accepts_prior_snapshot_with_matching_constituents(self) -> None:
        weights = pd.DataFrame({
            "date": ["2020-06-29", "2020-06-29"],
            "weight": [60.0, 40.0],
        }, index=["000001.XSHE", "600000.XSHG"])
        result = audit_weight_frame(
            "000300.XSHG",
            "2020-06-30",
            weights,
            ["000001.XSHE", "600000.XSHG"],
        )
        self.assertTrue(result["passed"])


if __name__ == "__main__":
    unittest.main()
