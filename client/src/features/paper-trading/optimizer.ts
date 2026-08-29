import type { MarketSymbol } from '@shared/market-research.interface';

import type { PaperMark } from './types';

export type OptimizerMethod = 'equal_weight' | 'inverse_vol' | 'mean_variance';

export interface OptimizerInputSeries {
  symbol: MarketSymbol;
  name: string;
  mark: PaperMark;
  closes: number[];
}

export interface OptimizerResult {
  method: OptimizerMethod;
  title: string;
  detail: string;
  cashPercent: number;
  legs: Array<{
    symbol: MarketSymbol;
    name: string;
    targetPercent: number;
    mark: PaperMark;
    annualVolPercent: number;
    annualReturnPercent: number;
  }>;
  summary: string;
}

function dailyReturns(closes: number[]) {
  const returns: number[] = [];
  for (let index = 1; index < closes.length; index += 1) {
    const prev = closes[index - 1];
    if (prev > 0) returns.push(closes[index] / prev - 1);
  }
  return returns;
}

function mean(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function stdev(values: number[]) {
  if (values.length < 2) return 0;
  const average = mean(values);
  return Math.sqrt(mean(values.map((value) => (value - average) ** 2)));
}

function clampWeights(raw: number[], investablePercent: number) {
  const positive = raw.map((value) => Math.max(0, value));
  const total = positive.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return positive.map(() => investablePercent / Math.max(1, positive.length));
  return positive.map((value) => (value / total) * investablePercent);
}

/**
 * Simple long-only optimizer on trailing daily returns.
 * Methods are intentionally transparent and non-levered.
 */
export function optimizePaperAllocation(
  series: OptimizerInputSeries[],
  method: OptimizerMethod,
  cashPercent = 20,
): OptimizerResult | null {
  const usable = series.filter((item) => item.closes.length >= 40 && item.mark.price > 0);
  if (usable.length < 2) return null;
  const investable = Math.max(0, Math.min(100, 100 - cashPercent));

  const stats = usable.map((item) => {
    const returns = dailyReturns(item.closes.slice(-126));
    const annualReturnPercent = mean(returns) * 252 * 100;
    const annualVolPercent = stdev(returns) * Math.sqrt(252) * 100;
    return { item, annualReturnPercent, annualVolPercent: Math.max(annualVolPercent, 1) };
  });

  let weights: number[] = [];
  let title = '';
  let detail = '';

  if (method === 'equal_weight') {
    weights = stats.map(() => investable / stats.length);
    title = '等权优化';
    detail = `可投资金 ${investable}% 在 ${stats.length} 只上平均分配`;
  } else if (method === 'inverse_vol') {
    const inv = stats.map((row) => 1 / row.annualVolPercent);
    weights = clampWeights(inv, investable);
    title = '逆波动风险平价';
    detail = '按近半年日收益波动的倒数分配权重，长只不杠杆';
  } else {
    // Mean-variance style: score = excess return / variance, long-only normalize.
    const scores = stats.map((row) => {
      const excess = Math.max(0, row.annualReturnPercent - 2);
      const variance = (row.annualVolPercent / 100) ** 2;
      return variance > 0 ? excess / variance : 0;
    });
    weights = clampWeights(scores, investable);
    title = '均值方差（长只近似）';
    detail = '用近半年年化超额收益 / 方差打分并归一；不是二次规划求解器';
  }

  const legs = stats.map((row, index) => ({
    symbol: row.item.symbol,
    name: row.item.name,
    targetPercent: Number(weights[index].toFixed(2)),
    mark: row.item.mark,
    annualVolPercent: Number(row.annualVolPercent.toFixed(2)),
    annualReturnPercent: Number(row.annualReturnPercent.toFixed(2)),
  })).filter((leg) => leg.targetPercent > 0.05);

  if (legs.length < 1) return null;
  const weightSum = legs.reduce((sum, leg) => sum + leg.targetPercent, 0);
  const scale = weightSum > 0 ? investable / weightSum : 1;
  const normalized = legs.map((leg) => ({
    ...leg,
    targetPercent: Number((leg.targetPercent * scale).toFixed(2)),
  }));

  return {
    method,
    title,
    detail,
    cashPercent,
    legs: normalized,
    summary: `${title} · ${normalized.map((leg) => `${leg.symbol} ${leg.targetPercent}%`).join(' / ')} · 现金 ${cashPercent}%`,
  };
}
