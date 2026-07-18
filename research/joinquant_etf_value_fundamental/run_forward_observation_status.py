from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

try:
    from .forward_observation import build_status, file_sha256
except ImportError:
    from forward_observation import build_status, file_sha256


ROOT = Path(__file__).resolve().parent
QUALITY_PATH = ROOT / "results" / "data_quality.json"
WALK_PATH = ROOT / "WALK_FORWARD_REPORT.json"
CAPITAL_PATH = ROOT / "CAPITAL_10K_STRESS_REPORT.json"
ANTI_PATH = ROOT / "results" / "ANTI_OVERFIT_REPORT.json"
GATE_PATH = ROOT / "FORWARD_GATE.json"
GATE_HASH_PATH = ROOT / "FORWARD_GATE.sha256"
OUTPUT_JSON = ROOT / "FORWARD_OBSERVATION_STATUS.json"
OUTPUT_MD = ROOT / "FORWARD_OBSERVATION_STATUS.md"


def run() -> dict[str, object]:
    quality = json.loads(QUALITY_PATH.read_text(encoding="utf-8"))
    walk = json.loads(WALK_PATH.read_text(encoding="utf-8"))
    capital = json.loads(CAPITAL_PATH.read_text(encoding="utf-8"))
    anti = json.loads(ANTI_PATH.read_text(encoding="utf-8"))
    actual_hash = file_sha256(GATE_PATH)
    expected_hash = GATE_HASH_PATH.read_text(encoding="utf-8").split()[0]
    status = build_status(
        quality,
        walk,
        capital,
        anti,
        gate_sha256=actual_hash,
        gate_hash_verified=actual_hash == expected_hash,
    )
    status["generated_at"] = datetime.now().astimezone().isoformat()
    OUTPUT_JSON.write_text(
        json.dumps(status, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    write_markdown(status)
    return status


def write_markdown(status: dict[str, object]) -> None:
    rows = [
        "# 未来模拟观察状态",
        "",
        f"生成时间：{status.get('generated_at', '')}",
        "",
        "结论：**未启动，禁止创建模拟账户和观察日志。**",
        "",
        f"- 事前门禁SHA-256：`{status['forward_gate_sha256']}`。",
        f"- 哈希核对：`{str(status['forward_gate_hash_verified']).lower()}`。",
        "- 日志策略：逐行追加，每条记录包含上一条哈希；现有记录数为0。",
        "- 最短观察：120个交易日、6个月度决策点、2次可执行配置变化。",
        "",
        "## 启动前提",
        "",
        "| 前提 | 状态 |",
        "|---|---|",
    ]
    for name, passed in status["prerequisites"].items():
        rows.append(f"| `{name}` | {'通过' if passed else '未通过'} |")
    rows.extend(
        [
            "",
            "历史数据门禁、滚动验证、1万元压力和反过拟合任一未通过，都不能创建第一条未来记录。当前 `forward_observation_authorized=false`、`real_money_allowed=false`。",
            "",
        ]
    )
    OUTPUT_MD.write_text("\n".join(rows), encoding="utf-8")


if __name__ == "__main__":
    result = run()
    print(
        json.dumps(
            {
                "status": result["status"],
                "forward_observation_authorized": result[
                    "forward_observation_authorized"
                ],
                "log_entries": result["log_entries"],
                "real_money_allowed": result["real_money_allowed"],
            },
            ensure_ascii=False,
        )
    )

