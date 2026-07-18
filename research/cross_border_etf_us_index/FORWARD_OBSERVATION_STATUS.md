# 跨境ETF前向观察门禁

状态：`not_authorized`。未来模拟观察尚未创建，真钱交易保持关闭。

| 检查 | 当前值 | 门槛 | 结果 |
|---|---:|---:|---|
| official_identity_and_fee_coverage | 0.625 | 1.0 | 失败 |
| historical_price_coverage | 1.0 | 0.95 | 通过 |
| historical_nav_iopv_coverage | 0.0 | 0.8 | 失败 |
| three_year_window_count | 1 | 3 | 失败 |
| positive_three_year_window_fraction | 1.0 | 0.6 | 通过 |
| best_year_positive_profit_share | 0.3892568829990672 | 0.5 | 通过 |
| best_carrier_positive_profit_share | 0.597320098545263 | 0.6 | 通过 |
| three_x_cost_does_not_reverse | 0.9692755600000005 | 0.0 | 通过 |
| premium_threshold_neighbours | 0 | 2 | 失败 |
| trend_neighbours | 2 | 2 | 通过 |
| max_drawdown | -0.2074111739428025 | -0.3 | 通过 |
| longest_underwater_days | 145 | 600 | 通过 |
| average_idle_cash_percent | 0.09325373545226141 | 0.25 | 通过 |
| fx_attribution | True | True | 通过 |
| premium_attribution | False | True | 失败 |
| simple_buy_and_hold_comparison | True | True | 通过 |

失败原因：官方身份/费率未覆盖全部候选；逐时 IOPV 覆盖为 0；完整三年窗口只有 1 个；无法进行真实溢价归因。

严格策略当前动作是现金。纯价格诊断数字仅用于研究，不生成第一条未来记录。
