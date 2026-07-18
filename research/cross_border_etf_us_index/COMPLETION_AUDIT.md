# 跨境ETF研究最终审计

状态：`research_complete_gate_failed`。研究交付完成，但策略门禁失败。

| 检查 | 结果 |
|---|---|
| research_lock_integrity | 通过 |
| locked_before_returns | 通过 |
| required_reports_present | 通过 |
| price_only_label_present | 通过 |
| premium_gate_not_misrepresented | 通过 |
| anti_overfit_failed_honestly | 通过 |
| forward_gate_closed | 通过 |
| no_future_log_created | 通过 |
| raw_private_files_excluded | 通过 |
| public_snapshot_excludes_private_history | 通过 |
| real_money_denied_everywhere | 通过 |

- 选定载体：标普500 513650；纳指100 513100。
- 共同交易日：796；完整三年窗口：1；空模型试验：200。
- 原始行情与私有历史未进入版本控制或前端分享快照。
- 最终 `forward_observation_authorized=false`、`real_money_allowed=false`。
