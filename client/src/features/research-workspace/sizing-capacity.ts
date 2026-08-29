import type { BacktestResult, MarketChartPoint } from '@shared/market-research.interface';

export interface KellySuggestion {
  fullKellyPercent: number;
  halfKellyPercent: number;
  quarterKellyPercent: number;
  recommendedPercent: number;
  edgeAnnualPercent: number;
  volatilityAnnualPercent: number;
  cappedBySandbox: boolean;
  summary: string;
}

export interface CapacityEstimate {
  averageDailyAmount: number | null;
  averageDailyVolume: number | null;
  sampleDays: number;
  participationOnePercentNotional: number | null;
  participationFivePercentNotional: number | null;
  virtualCapitalShareOfAdvPercent: number | null;
  warning: string | null;
  summary: string;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Continuous-growth Kelly approximation using annualized excess return / variance.
 * Conservative: never recommends leverage, and is further capped by sandbox single-trade limit.
 */
export function suggestKellySize(input: {
  outOfSampleCagrPercent: number;
  outOfSampleVolatilityPercent: number;
  cashYieldPercent: number;
  maxSingleTradePct: number;
}): KellySuggestion {
  const mu = input.outOfSampleCagrPercent / 100;
  const rf = input.cashYieldPercent / 100;
  const sigma = Math.max(input.outOfSampleVolatilityPercent / 100, 1e-6);
  const excess = mu - rf;
  const full = excess <= 0 ? 0 : excess / (sigma * sigma);
  const fullKellyPercent = clamp(full * 100, 0, 100);
  const halfKellyPercent = clamp(fullKellyPercent / 2, 0, 100);
  const quarterKellyPercent = clamp(fullKellyPercent / 4, 0, 100);
  const recommendedRaw = halfKellyPercent;
  const recommendedPercent = clamp(recommendedRaw, 0, input.maxSingleTradePct);
  const cappedBySandbox = recommendedRaw > input.maxSingleTradePct + 1e-9;

  const summary = excess <= 0
    ? '样本外超额收益为负，Kelly 建议仓位为 0；不要因为曲线好看加仓。'
    : `半 Kelly 约 ${halfKellyPercent.toFixed(1)}%${cappedBySandbox ? `，已被单次上限压到 ${recommendedPercent.toFixed(1)}%` : ''}（全 Kelly ${fullKellyPercent.toFixed(1)}%）。`;

  return {
    fullKellyPercent: Number(fullKellyPercent.toFixed(2)),
    halfKellyPercent: Number(halfKellyPercent.toFixed(2)),
    quarterKellyPercent: Number(quarterKellyPercent.toFixed(2)),
    recommendedPercent: Number(recommendedPercent.toFixed(2)),
    edgeAnnualPercent: Number((excess * 100).toFixed(2)),
    volatilityAnnualPercent: Number(input.outOfSampleVolatilityPercent.toFixed(2)),
    cappedBySandbox,
    summary,
  };
}

export function estimateCapacity(priceSeries: MarketChartPoint[], virtualCapital: number): CapacityEstimate {
  const recent = priceSeries.slice(-60);
  if (recent.length < 10) {
    return {
      averageDailyAmount: null,
      averageDailyVolume: null,
      sampleDays: recent.length,
      participationOnePercentNotional: null,
      participationFivePercentNotional: null,
      virtualCapitalShareOfAdvPercent: null,
      warning: '成交额样本不足，无法做容量粗估。',
      summary: '容量估计不可用',
    };
  }

  const amounts = recent.map((bar) => {
    if (Number.isFinite(bar.volume) && bar.volume > 0) {
      // amount not always present on chart points; approximate with close * volume.
      return bar.close * bar.volume;
    }
    return 0;
  }).filter((value) => value > 0);

  const volumes = recent.map((bar) => bar.volume).filter((value) => value > 0);
  if (!amounts.length) {
    return {
      averageDailyAmount: null,
      averageDailyVolume: null,
      sampleDays: recent.length,
      participationOnePercentNotional: null,
      participationFivePercentNotional: null,
      virtualCapitalShareOfAdvPercent: null,
      warning: '缺少有效成交量字段。',
      summary: '容量估计不可用',
    };
  }

  const averageDailyAmount = amounts.reduce((sum, value) => sum + value, 0) / amounts.length;
  const averageDailyVolume = volumes.length
    ? volumes.reduce((sum, value) => sum + value, 0) / volumes.length
    : null;
  const participationOnePercentNotional = averageDailyAmount * 0.01;
  const participationFivePercentNotional = averageDailyAmount * 0.05;
  const virtualCapitalShareOfAdvPercent = averageDailyAmount > 0
    ? (virtualCapital / averageDailyAmount) * 100
    : null;

  let warning: string | null = null;
  if (virtualCapitalShareOfAdvPercent !== null && virtualCapitalShareOfAdvPercent > 5) {
    warning = `虚拟本金约占近 60 日均成交额的 ${virtualCapitalShareOfAdvPercent.toFixed(1)}%，日线回测会高估可实现成交。`;
  } else if (virtualCapitalShareOfAdvPercent !== null && virtualCapitalShareOfAdvPercent > 1) {
    warning = `虚拟本金约占近 60 日均成交额的 ${virtualCapitalShareOfAdvPercent.toFixed(1)}%，需要更谨慎的冲击成本假设。`;
  }

  const summary = `近 ${recent.length} 日均成交额约 ¥${(averageDailyAmount / 1e8).toFixed(2)} 亿 · 1% 参与度约 ¥${(participationOnePercentNotional / 1e4).toFixed(1)} 万`;

  return {
    averageDailyAmount: Number(averageDailyAmount.toFixed(0)),
    averageDailyVolume: averageDailyVolume === null ? null : Number(averageDailyVolume.toFixed(0)),
    sampleDays: recent.length,
    participationOnePercentNotional: Number(participationOnePercentNotional.toFixed(0)),
    participationFivePercentNotional: Number(participationFivePercentNotional.toFixed(0)),
    virtualCapitalShareOfAdvPercent: virtualCapitalShareOfAdvPercent === null
      ? null
      : Number(virtualCapitalShareOfAdvPercent.toFixed(2)),
    warning,
    summary,
  };
}

export function buildResearchAuditBundle(result: BacktestResult) {
  return {
    exportType: 'quantpilot-research-audit',
    version: 1,
    exportedAt: new Date().toISOString(),
    runId: result.runId,
    generatedAt: result.generatedAt,
    request: result.request,
    asset: result.asset,
    strategy: result.strategy,
    data: result.data,
    metrics: result.metrics,
    comparison: result.comparison,
    execution: result.execution,
    riskAnalytics: result.riskAnalytics,
    walkForward: result.walkForward,
    marketRegime: result.marketRegime,
    validation: result.validation,
    sensitivity: result.sensitivity,
    verdict: result.verdict,
    methodology: result.methodology,
    disclosures: result.disclosures,
    tradesTail: result.trades.slice(-50),
    capacity: estimateCapacity(result.priceSeries, result.request.initialCapital),
    kelly: suggestKellySize({
      outOfSampleCagrPercent: result.metrics.outOfSample.cagrPercent,
      outOfSampleVolatilityPercent: result.metrics.outOfSample.volatilityPercent,
      cashYieldPercent: result.request.cashYieldPercent,
      maxSingleTradePct: 100,
    }),
  };
}

export function downloadJson(filename: string, payload: unknown) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
