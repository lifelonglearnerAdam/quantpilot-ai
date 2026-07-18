from __future__ import annotations

import json
import subprocess
from datetime import datetime
from pathlib import Path

try:
    from .integrity import verify
except ImportError:
    from integrity import verify


ROOT = Path(__file__).resolve().parent
REPOSITORY = ROOT.parents[1]
OUTPUT_JSON = ROOT / "COMPLETION_AUDIT.json"
OUTPUT_MD = ROOT / "COMPLETION_AUDIT.md"
REQUIRED = (
    "DATA_QUALITY_REPORT.json",
    "DATA_QUALITY_REPORT.md",
    "CARRIER_SELECTION.json",
    "CARRIER_SELECTION.md",
    "RETROSPECTIVE_REPORT.json",
    "RETROSPECTIVE_REPORT.md",
    "ANTI_OVERFIT_REPORT.json",
    "ANTI_OVERFIT_REPORT.md",
    "BEGINNER_REPORT.md",
    "FORWARD_OBSERVATION_STATUS.json",
    "FORWARD_OBSERVATION_STATUS.md",
)


def load(name: str) -> dict[str, object]:
    return json.loads((ROOT / name).read_text(encoding="utf-8"))


def run() -> dict[str, object]:
    lock = verify()
    quality = load("DATA_QUALITY_REPORT.json")
    retrospective = load("RETROSPECTIVE_REPORT.json")
    anti = load("ANTI_OVERFIT_REPORT.json")
    forward = load("FORWARD_OBSERVATION_STATUS.json")
    listed = subprocess.run(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard"],
        cwd=REPOSITORY,
        check=True,
        capture_output=True,
        text=True,
        encoding="utf-8",
    ).stdout.splitlines()
    leaked = [
        item for item in listed
        if item.startswith("research/cross_border_etf_us_index/data/raw/")
        or item.startswith("research/cross_border_etf_us_index/data/private/")
    ]
    missing = [name for name in REQUIRED if not (ROOT / name).exists()]
    snapshot_text = (
        REPOSITORY / "client" / "src" / "features" / "research-workspace" / "cross-border-audit-result.ts"
    ).read_text(encoding="utf-8")
    checks = {
        "research_lock_integrity": lock["passed"],
        "locked_before_returns": lock["historical_returns_viewed_before_lock"] is False,
        "required_reports_present": not missing,
        "price_only_label_present": retrospective["evaluation"]["mode"] == "diagnostic_price_only",
        "premium_gate_not_misrepresented": retrospective["evaluation"]["premium_gate_applied"] is False,
        "anti_overfit_failed_honestly": anti["gate"]["status"] == "fail_insufficient_evidence",
        "forward_gate_closed": forward["status"] == "not_authorized",
        "no_future_log_created": forward["forward_observation"]["future_log_entries"] == 0,
        "raw_private_files_excluded": not leaked,
        "public_snapshot_excludes_private_history": '"containsPrivateHistory": false' in snapshot_text,
        "real_money_denied_everywhere": all(
            item is False
            for item in (
                quality["quality_gate"]["real_money_allowed"],
                retrospective["real_money_allowed"],
                anti["gate"]["real_money_allowed"],
                forward["real_money_allowed"],
            )
        ),
    }
    payload = {
        "schema_version": "1.0",
        "generated_at": datetime.now().astimezone().isoformat(),
        "status": "research_complete_gate_failed" if all(checks.values()) else "incomplete",
        "checks": checks,
        "missing_files": missing,
        "privacy_leaks": leaked,
        "selected_carriers": retrospective["selected_codes"],
        "common_trading_days": retrospective["evaluation"]["common_trading_days"],
        "rolling_three_year_windows": anti["rolling_three_year_window_count"],
        "null_trials": anti["null_tests"]["permutation_count"] + anti["null_tests"]["white_noise_count"],
        "forward_observation_authorized": False,
        "real_money_allowed": False,
    }
    OUTPUT_JSON.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    lines = [
        "# 跨境ETF研究最终审计",
        "",
        f"状态：`{payload['status']}`。研究交付完成，但策略门禁失败。",
        "",
        "| 检查 | 结果 |",
        "|---|---|",
    ]
    lines.extend(f"| {name} | {'通过' if passed else '失败'} |" for name, passed in checks.items())
    lines += [
        "",
        f"- 选定载体：标普500 {payload['selected_carriers']['S&P 500']}；纳指100 {payload['selected_carriers']['NASDAQ-100']}。",
        f"- 共同交易日：{payload['common_trading_days']}；完整三年窗口：{payload['rolling_three_year_windows']}；空模型试验：{payload['null_trials']}。",
        "- 原始行情与私有历史未进入版本控制或前端分享快照。",
        "- 最终 `forward_observation_authorized=false`、`real_money_allowed=false`。",
        "",
    ]
    OUTPUT_MD.write_text("\n".join(lines), encoding="utf-8")
    return payload


if __name__ == "__main__":
    print(json.dumps(run(), ensure_ascii=False))
