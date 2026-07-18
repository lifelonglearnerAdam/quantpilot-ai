from __future__ import annotations

import unittest

try:
    from .render_beginner_report import render
except ImportError:
    from render_beginner_report import render


class BeginnerResearchReportTests(unittest.TestCase):
    def test_report_exposes_gate_without_fake_returns(self) -> None:
        content = render()
        self.assertIn("当前禁止价值收益回测", content)
        self.assertIn("“无收益”不是零收益", content)
        self.assertIn("个人研究默认私有", content)
        self.assertIn("反过拟合检测", content)
        self.assertIn("多重试验惩罚", content)
        self.assertIn("11 项检查全部未执行", content)
        self.assertIn("否定性完成", content)
        self.assertIn("未来观察日志：0条", content)
        self.assertIn("候选策略为无", content)
        self.assertNotIn("F1累计收益", content)

    def test_report_is_mobile_responsive(self) -> None:
        content = render()
        self.assertIn('name="viewport"', content)
        self.assertIn("@media (max-width: 620px)", content)


if __name__ == "__main__":
    unittest.main()
