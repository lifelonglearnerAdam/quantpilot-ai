# 聚宽已登录会话取数说明

当前状态：用户已确认登录聚宽网页；本地环境没有获得该标签页的控制通道，也没有已认证的 `jqdatasdk` 会话。为了不读取 Cookie、密码或浏览器缓存，取数必须在聚宽“研究”环境中运行以下只读脚本。

## 运行顺序

1. `JOINQUANT_RESEARCH_VERIFIER.py`
   - 只检查 5 个历史日期 × 4 个指数的成分/权重时点，以及财务报告修订身份字段。
   - 输出 `quantpilot_value_verifier.json`。
   - 任一日期返回未来快照、历史成分交集低于95%、财务表缺少 `pub_date/source_id/report_type` 或修订样本不足时，立即停止后续导出。
2. `joinquant_historical_index_export.py`
   - 导出 2015-01 至 2026-06 的四个指数月末历史成分和权重。
   - 输出目录 `quantpilot_joinquant_export/`；预计 48 个年度文件和一个清单。
3. `joinquant_financial_revision_export.py`
   - 按历史成分全集导出利润表、资产负债表、现金流量表的报告期版本。
   - 保留 `pub_date`、`source_id`、`end_date`、`report_type`；达到单次5000行上限即报错，不静默截断。
   - 输出目录 `quantpilot_joinquant_financial_export/`。
4. `joinquant_monthly_valuation_export.py`
   - 导出每个月末当时可见的市值、PB、PE和股本口径。
   - 市值同时保存聚宽“亿元”原值和换算后的人民币元值。
   - 输出目录 `quantpilot_joinquant_valuation_export/`；预计 12 个年度文件和一个清单。

## 禁止事项

- 不在实盘策略环境运行，不调用下单函数，不连接券商。
- 不把账号、密码、Cookie、Token或验证码写入脚本和导出文件。
- 不使用今天成分回填历史，不接受晚于查询日的最近权重或估值快照。
- 不绕过平台额度、验证码、付费墙或限流；遇到失败保留错误清单并停止。

## 下载后的本地位置

将三类导出的 JSON 文件放入：

`research/joinquant_etf_value_fundamental/data/manual_joinquant_export/`

该目录和规范化全量输出目录均被 Git 忽略，个人研究数据不会进入公开分享包。随后本地依次运行三个验收器：

- `import_joinquant_index_exports.py`
- `import_joinquant_financial_exports.py`
- `import_joinquant_valuation_exports.py`

验收后仍需重新运行数据质量、F1/F2/F3、1万元整手压力和反过拟合门禁；“接口能调用”本身不等于研究通过。

