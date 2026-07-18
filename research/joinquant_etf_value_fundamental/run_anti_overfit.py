from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

try:
    from .anti_overfit import build_blocked_report, load_and_evaluate
    from .integrity import verify_research_lock
except ImportError:
    from anti_overfit import build_blocked_report, load_and_evaluate
    from integrity import verify_research_lock


ROOT = Path(__file__).resolve().parent
QUALITY_PATH = ROOT / "results" / "data_quality.json"
EVIDENCE_PATH = ROOT / "data" / "private_joinquant" / "anti_overfit_evidence.json"
OUTPUT_JSON = ROOT / "results" / "ANTI_OVERFIT_REPORT.json"
OUTPUT_MD = ROOT / "results" / "ANTI_OVERFIT_REPORT.md"


def run() -> dict[str, object]:
    lock = verify_research_lock()
    quality = json.loads(QUALITY_PATH.read_text(encoding="utf-8")) if QUALITY_PATH.exists() else {}
    authorized = quality.get("historical_value_backtest_authorized") is True
    if not lock.get("passed"):
        report = build_blocked_report(quality, lock_verified=False)
    elif not authorized:
        report = build_blocked_report(quality, lock_verified=True)
    elif not EVIDENCE_PATH.exists():
        report = load_and_evaluate(EVIDENCE_PATH, lock_verified=True)
    else:
        report = load_and_evaluate(EVIDENCE_PATH, lock_verified=True)
    report["generated_at"] = datetime.now().astimezone().isoformat()
    report["evidence_path"] = (
        str(EVIDENCE_PATH.relative_to(ROOT)).replace("\\", "/")
        if EVIDENCE_PATH.exists()
        else None
    )
    OUTPUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_JSON.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    write_markdown(report)
    return report


def write_markdown(report: dict[str, object]) -> None:
    checks = report.get("checks", {})
    rows = [
        "# 反过拟合检测报告",
        "",
        f"生成时间：{report.get('generated_at', '')}",
        "",
        f"结论：**{'通过' if report.get('passed') else '失败关闭'}**",
        "",
        "本报告不是收益展示页。只有完整历史数据门禁、冻结规则和可复核证据同时存在时，检测才会执行；缺失数据不会被合成值替代。",
        "",
        f"状态：`{report.get('status')}`；未来模拟授权：`{report.get('forward_observation_authorized', False)}`；真实资金：`false`。",
        "",
        "## 检测项",
        "",
        "| 检测 | 状态 | 说明 |",
        "|---|---|---|",
    ]
    for name, item in checks.items() if isinstance(checks, dict) else []:
        state = "通过" if item.get("passed") else "未执行/失败"
        rows.append(f"| `{name}` | {state} | {item.get('reason', '')} |")
    rows.extend(["", "## 阻断原因", ""])
    findings = report.get("blocking_findings", [])
    if findings:
        rows.extend(f"- {item}" for item in findings)
    else:
        rows.append("- 无")
    rows.extend(
        [
            "",
            "## 多重试验记录",
            "",
            f"试验次数：`{report.get('trial_count')}`。每次策略/参数搜索必须计数，安慰剂检验的经验 p 值按试验次数做 Bonferroni 惩罚。",
            "",
            "任何检测失败都只能停留在研究或观察阶段，不得自动连接券商或生成真实交易指令。",
            "",
        ]
    )
    OUTPUT_MD.write_text("\n".join(rows), encoding="utf-8")


if __name__ == "__main__":
    payload = run()
    print(json.dumps({
        "status": payload.get("status"),
        "passed": payload.get("passed"),
        "forward_observation_authorized": payload.get("forward_observation_authorized"),
    }, ensure_ascii=False))
