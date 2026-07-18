from __future__ import annotations

import unittest

from download_official_financial_reports import (
    choose_report,
    is_full_annual_report,
    normalized_title,
    report_query_params,
)


class OfficialFinancialReportDownloadTest(unittest.TestCase):
    def test_exact_report_excludes_summary_and_revision(self) -> None:
        self.assertTrue(is_full_annual_report("2025年年度报告", 2025))
        self.assertTrue(is_full_annual_report("招商银行股份有限公司2025年度报告", 2025))
        self.assertTrue(is_full_annual_report("紫金矿业集团股份有限公司2024年年报报告", 2024))
        self.assertTrue(is_full_annual_report("2025 年 年度报告", 2025))
        self.assertTrue(is_full_annual_report("贵州茅台2025年年度报告", 2025))
        self.assertFalse(is_full_annual_report("2025年年度报告摘要", 2025))
        self.assertFalse(is_full_annual_report("贵州茅台2025年年度报告（英文版）", 2025))
        self.assertFalse(is_full_annual_report("2025年年度报告（修订版）", 2025))

    def test_choose_report_fails_closed_on_ambiguity(self) -> None:
        with self.assertRaises(RuntimeError):
            choose_report([], 2025)
        with self.assertRaises(RuntimeError):
            choose_report([
                {"announcementTitle": "2025年年度报告"},
                {"announcementTitle": "2025 年 年度报告"},
            ], 2025)

    def test_exchange_query_routing(self) -> None:
        self.assertEqual(report_query_params("600519", "x")["column"], "sse")
        self.assertEqual(report_query_params("688256", "x")["plate"], "sh")
        self.assertEqual(report_query_params("300750", "x")["column"], "szse")
        self.assertEqual(report_query_params("002371", "x")["plate"], "sz")

    def test_title_normalization_removes_cninfo_highlight_tags(self) -> None:
        self.assertEqual(normalized_title("2025年<em>年度报告</em>"), "2025年年度报告")


if __name__ == "__main__":
    unittest.main()
