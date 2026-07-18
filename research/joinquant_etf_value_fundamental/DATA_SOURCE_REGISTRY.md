# 数据源注册表

记录时间：2026-07-17（Asia/Shanghai）。状态为“待平台核实”或“仅交叉校验”的来源不得进入历史基本面主信号。

| 数据 | 来源与入口 | 层级 | 时点/口径 | 当前状态 | 授权与限制 |
|---|---|---|---|---|---|
| 沪市ETF上市、基金资料 | 上海证券交易所ETF页面，例如 `https://www.sse.com.cn/assortment/fund/list/etfinfo/basic/index.shtml?FUNDID=510300` | 官方一手 | 页面当前可达；交易所时区Asia/Shanghai | 可用于证券身份和当前载体核对；历史快照待登记 | 公开页面仅用于研究引用；商业再分发条款需另行确认 |
| 深市ETF列表与资料 | 深圳证券交易所 `https://www.szse.cn/market/product/list/etfList/index.html` | 官方一手 | 当前列表；历史生效日需另取公告 | 可用于159915身份核对 | 同上 |
| 指数规则、成分与权重 | 中证指数 `https://www.csindex.com.cn/#/indices/family/detail?indexCode=000300` | 官方一手 | 当前规则/成分可查；必须保存生效日 | 当前页面可达；历史成分序列尚未注册，历史信号失败关闭 | 不用当前成分回填历史 |
| 公司财报与公告时间 | 巨潮资讯 `https://www.cninfo.com.cn/new/index`、交易所公告 | 官方一手 | 报告期、公告日、首次披露/更正必须分开；人民币，单位按报表原文 | 页面可达；结构化批量提取和30份人工抽样待完成 | 不绕过验证码、访问频控或下载限制；PDF引用保留页码 |
| 基金定期报告、费率、持仓 | 各基金管理人官网及交易所披露 | 官方一手 | 按报告期和公告日；持仓权重不得跨期回填 | 待逐基金登记 | 只引用公开报告，不用基金管理公司财报替代底层公司价值 |
| 聚宽历史成分 | 目标验证 `get_index_stocks(index, date)` | 聚宽结构化 | 必须确认传入历史日期返回当时成分及生效规则 | 待可控登录会话核实 | 不保存账号、Cookie或Token；未核实前不得作为真值 |
| 聚宽财务 | 目标验证 `get_fundamentals`及财务库公告字段 | 聚宽结构化 | 必须区分报告期、公告日、可用日和修订值 | 待可控登录会话核实 | 若仅有修订后值，报告“修订数据偏差” |
| 聚宽行情与基金字段 | `get_price`、证券信息、停牌/涨跌停、基金资料 | 聚宽结构化 | 前复权价格；前一日信号、次日执行 | 待平台复核费率、复权与字段语义 | 只在用户当前会话操作，不绕过登录 |
| ETF日线主快照 | 东方财富公开行情端点，URL逐文件写入 `server/modules/market-research/snapshots/manifest.json` | 第三方 | `fqt=1`前复权，Asia/Shanghai；2012/2013—2026-07-17 | 可复现行情与第二来源交叉校验，不是基本面主真值 | 公开接口稳定性和商业许可需另行确认 |
| ETF日线第二来源 | Yahoo Finance图表接口 | 第三方校验 | 调整收盘价，时区需归一化 | 仅抽样对照；云端曾无法访问 | 不在来源差异时自动选择对策略有利的一方 |
| 旧研究行情缓存 | `research/joinquant_etf_rotation/data/` | 本地只读快照 | 文件日期见文件名；来源记录在旧结果 | 只用于复现旧负面研究，不进入新基本面公式 | 已被Git忽略，不随应用公开发布 |

## 当前缺口与失败关闭

1. 尚无2015—2026逐期真实指数成分和权重快照。
2. 尚无按首次公告日对齐、可区分修订值的全成分财务表。
3. 尚未完成10家公司×3报告期的官方财报人工抽样。
4. 尚未取得可用于历史回测的基金净值/IOPV折溢价序列。
5. 因以上缺口，当前只能建设数据模型和审计器，不能发布任何历史“价值增强收益”数字。

## 2026-07-17追加登记：中证指数当前成分与月末权重

- 官方当前成分文件：`autofile/cons/{index}cons.xls`；官方月末权重文件：`autofile/closeweight/{index}closeweight.xls`。
- 已下载并哈希登记000300、000905、000015各两份文件；原始文件只保存在本地忽略目录，清单位于 `data/manifests/current_official_constituents.json`。
- 规范化快照为 `data/normalized/current_official_index_weights.json`，SHA-256为 `5d5c96c4f4f93acf574bc0580dc0df517e105b2008ba984555d47c8006a14b0c`。
- 000300/000905/000015分别有300/500/50只成分，权重和为1.00008/0.99991/1.00001；2026-07-17成分集合与2026-06-30权重集合逐项一致。
- 这些只是当前官方快照，不是2015—2026历史序列，`historical_signal_eligible=false`。不得用它们回填过去。

## 2026-07-17追加登记：基金载体、创业板指数与官方财报样本

- 上交所公开接口已核对510300、510500、510880、518880的基金身份、跟踪指数、上市日、总份额和2026-07-17场内行情；接口URL逐基金写入 `results/fund_and_index_audit.json`。上交所总份额单位为万份，规模仅以“总份额×当日官方场内价格”估算量级，不冒充基金资产净值。
- 易方达官网 `https://www.efunds.com.cn/fund/159915.shtml` 已核对159915当前基金资产净值、管理费0.15%、托管费0.05%及官方法律文件。页面SHA-256和下载文档SHA-256写入基金审计JSON。
- 五只基金的近20/60日成交额来自既有第三方行情快照，逐文件哈希已写入审计JSON；用于载体流动性审计，不替代官方基本面真值。
- 国证指数官网 `https://www.cnindex.com.cn/` 已登记399006创业板指数当前100只成分、编制规则及官方规则PDF。规范化文件为 `data/normalized/current_official_chinext_snapshot.json`，SHA-256为 `7591aa74296c5aad0c981080a9fcc717e3383f4d28b30e7a8ff25af94f839b82`。接口只给10只数值权重且把2026-06请求返回为2026-07-17当前快照，因此历史信号失败关闭。
- 巨潮资讯已下载当前官方沪深300权重前十家公司2023、2024、2025年共30份原始全文年报，总计30/30；原始PDF保存在忽略目录，公告ID、URL、公告日、SHA-256和页码证据写入 `data/manifests/official_financial_reports.json` 与 `ETF_FUNDAMENTAL_SNAPSHOTS/current_2026-06-30/official_manual_fact_samples.json`。
- 30个主要会计数据页已全部渲染并视觉核对；这只完成官方事实人工样本，不代表已获得全成分、逐期、按首次公告日和修订版本重建的结构化历史财务序列。
- 数据完整性异常：`data/manifests/normalized_current_index_weights.json` 声明SHA-256为 `5d5c96…`，实际规范化文件SHA-256为 `475923…`。协议错误修正额度已用完，本次不改写原清单，只在 `FUND_AND_INDEX_AUDIT.md` 与总数据门禁中记录为严重阻断项。

## 2026-07-18追加登记：聚宽公开文档、创业板月末完整权重与公告限流

- 聚宽官方公开JQData文档确认 `get_index_stocks(index, date)` 支持历史日期，`get_index_weights(index, date)` 提供2005年至今的月度权重；但无精确日期时会返回最近快照。原文快照只保存在本地忽略目录，文档哈希与能力摘录写入 `data/manifests/joinquant_api_capability_audit.json`，原文SHA-256为 `081359b0293e26a87c28e83f1f65457e606658129f410627ad5be7e9b53a5cfa`。
- 历史权重使用时必须保存返回行中的真实 `date`；若真实日期晚于查询日，必须拒绝该快照，不能接受“最近日期”造成的未来数据。
- 聚宽官方文档明确说明：`get_fundamentals` 对修订财报通常采用最新更新值，不能宣称完全时间点正确。报告期表可提供 `pub_date`、`source_id`、`end_date`、`report_type`；必须保留各版本并只选择决策日当时已公告的版本。当前仅完成文档能力审计，尚未在登录会话中执行数据探针。
- 国证官网 `sample-detail/download-history?indexcode=399006` 的名称带“history”，但实测不同历史参数返回相同文件，只含2026-06-30一个月末快照。该文件有100只创业板成分，权重和99.99%，前十大56.96%；原始XLSX SHA-256为 `e60266f1d5503d19a156e079100d8971aac6d2a79c53062c7c680c24224124dd`，规范化文件为 `data/normalized/official_chinext_month_end_2026-06-30.json`，SHA-256为 `6de9a71f26c5bff4b5ea102cc0a217143ffd1315dcd63dac98f2c723567b5791`。它是完整单期证据，不是历史序列，`historical_signal_eligible=false`。
- 中证调样公告搜索列表可达，但详情接口连续5次返回HTTP 403。下载器已自动停止并把 `run_complete=false`、失败数和停机原因写入 `data/manifests/index_rebalance_announcements.json`；不得把搜索命中或失败公告计为历史覆盖。
- 聚宽复核入口为 `JOINQUANT_RESEARCH_VERIFIER.py`；历史权重、三张报表版本和月度估值分别由 `joinquant_historical_index_export.py`、`joinquant_financial_revision_export.py` 与 `joinquant_monthly_valuation_export.py` 导出。导出结果默认只保存在用户私有文件区，`import_joinquant_index_exports.py`、`import_joinquant_financial_exports.py` 负责本地哈希和失败关闭验收。
- 月度估值导出由 `import_joinquant_valuation_exports.py` 单独验收：逐行拒绝未来日期、非有限值、重复代码和亿元/CNY单位不一致；历史月份覆盖低于80%时失败关闭。原始导出和规范化全量数据仍在Git忽略的私有目录中。
