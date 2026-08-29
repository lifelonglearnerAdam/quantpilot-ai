import type { BacktestResult } from '@shared/market-research.interface';

import { estimateCapacity, suggestKellySize } from './sizing-capacity';

function signed(value: number) {
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
}

export function buildMarkdownResearchReport(result: BacktestResult) {
  const kelly = suggestKellySize({
    outOfSampleCagrPercent: result.metrics.outOfSample.cagrPercent,
    outOfSampleVolatilityPercent: result.metrics.outOfSample.volatilityPercent,
    cashYieldPercent: result.request.cashYieldPercent,
    maxSingleTradePct: 100,
  });
  const capacity = estimateCapacity(result.priceSeries, result.request.initialCapital);
  const lines = [
    `# QuantPilot 研究报告`,
    ``,
    `- 导出时间：${new Date().toISOString()}`,
    `- Run ID：\`${result.runId}\``,
    `- 标的：${result.asset.name}（${result.asset.symbol}）`,
    `- 策略：${result.strategy.name}`,
    `- 区间：${result.data.actualStartDate} → ${result.data.actualEndDate}`,
    `- 样本外起点：${result.data.splitDate}`,
    ``,
    `## 裁决`,
    ``,
    `- 级别：**${result.verdict.level}**`,
    `- 标题：${result.verdict.title}`,
    `- 说明：${result.verdict.detail}`,
    `- 真钱自动交易：关闭`,
    ``,
    `## 核心指标`,
    ``,
    `| 范围 | 年化 | 最大回撤 | Sharpe | 波动 |`,
    `|---|---:|---:|---:|---:|`,
    `| 全区间 | ${signed(result.metrics.full.cagrPercent)} | -${result.metrics.full.maxDrawdownPercent}% | ${result.metrics.full.sharpe.toFixed(2)} | ${result.metrics.full.volatilityPercent}% |`,
    `| 样本外 | ${signed(result.metrics.outOfSample.cagrPercent)} | -${result.metrics.outOfSample.maxDrawdownPercent}% | ${result.metrics.outOfSample.sharpe.toFixed(2)} | ${result.metrics.outOfSample.volatilityPercent}% |`,
    ``,
    `## 诚实对照`,
    ``,
    `- vs 标的持有：${signed(result.comparison.versusAssetOosCagrPercent)}`,
    `- vs 黄金：${signed(result.comparison.versusGoldOosCagrPercent)}`,
    `- vs 现金：${signed(result.comparison.versusCashOosCagrPercent)}`,
    `- 结论：${result.comparison.honestConclusion}`,
    ``,
    `## 机构层`,
    ``,
    `- 风险：${result.riskAnalytics?.summary ?? '—'}`,
    `- Walk-forward：${result.walkForward?.summary ?? '—'}`,
    `- 净化验证：${result.purgedValidation?.summary ?? '—'}`,
    `- 嵌套评分：${result.nestedValidation?.summary ?? '—'}`,
    `- 市场状态：${result.marketRegime?.title ?? '—'}（${result.marketRegime?.detail ?? ''}）`,
    `- 归因：${result.performanceAttribution?.summary ?? '—'}`,
    `- 体制条件：${result.regimeConditional?.summary ?? '—'}`,
    ``,
    `## 仓位与容量`,
    ``,
    `- Kelly：${kelly.summary}`,
    `- 容量：${capacity.summary}`,
    capacity.warning ? `- 容量警告：${capacity.warning}` : '',
    ``,
    `## 验证门禁`,
    ``,
    ...(result.validation ?? []).map((item) => `- [${item.status}] **${item.name}**：${item.detail}`),
    ``,
    `## 方法与披露`,
    ``,
    ...(result.methodology ?? []).map((item) => `- ${item}`),
    ``,
    ...(result.disclosures ?? []).map((item) => `- ${item}`),
    ``,
  ].filter(Boolean);

  return lines.join('\n');
}

export function downloadText(filename: string, content: string, mime = 'text/markdown;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
