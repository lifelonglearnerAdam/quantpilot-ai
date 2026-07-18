# QuantGPT 开源参考审计

审计日期：2026-07-18。以下内容来自公开 GitHub 仓库，未读取任何登录态、私有数据或密钥。

| 仓库 | 固定提交 | 许可证 | 与本研究相关的实际代码 | 结论 |
|---|---|---|---|---|
| [Miasyster/QuantGPT](https://github.com/Miasyster/QuantGPT) | `db5dc445b5fb298a98dd10a571238b2d94e328fc` | MIT | `anti_overfit.py`、`rolling_validator.py`、`adversarial_validator.py` | 可借鉴检验类型；固定阈值、四项等权分数和默认中性分不直接采用 |
| [rnikitin/QuantGPT](https://github.com/rnikitin/QuantGPT) | `97ed9191d26cecb3f51115f31cb5e41014188a8a` | MIT | vectorbt Pro 文档抓取、向量检索、Chainlit 聊天 | 不是反过拟合引擎，不作为收益或稳健性证据 |

## 采用的部分

- 滚动前推窗口；
- 标签置换/安慰剂；
- 时序扰动、随机子池、噪声注入的破坏性思路；
- 把检测结果和研究记录分开保存。

## 未采用的部分

- 没有把“通过若干项目”换算成可投资分数；
- 没有在检测没有执行时给中性分或收益数字；
- 没有允许 AI 通过反复试验挑选最好参数；
- 没有把 vectorbt Pro 文档问答当作市场数据或回测证据。

所有衍生实现仍受本项目研究锁、数据门禁和 `real_money_allowed=false` 约束。

