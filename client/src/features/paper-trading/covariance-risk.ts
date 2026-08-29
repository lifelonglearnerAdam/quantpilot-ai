import type { MarketSymbol } from '@shared/market-research.interface';

import type { PaperMark, PaperSnapshot } from './types';

export interface CovarianceRiskInput {
  symbol: MarketSymbol;
  name: string;
  weightPercent: number;
  closes: number[];
  mark: PaperMark;
}

export interface CovarianceRiskReport {
  portfolioVolPercent: number;
  contributions: Array<{
    symbol: MarketSymbol;
    name: string;
    weightPercent: number;
    marginalRiskPercent: number;
    riskContributionPercent: number;
  }>;
  pairwiseAvgCorrelation: number;
  summary: string;
}

function returnsFromCloses(closes: number[]) {
  const out: number[] = [];
  for (let i = 1; i < closes.length; i += 1) {
    if (closes[i - 1] > 0) out.push(closes[i] / closes[i - 1] - 1);
  }
  return out;
}

function mean(values: number[]) {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}

/**
 * Annualized portfolio volatility and Euler risk contributions from sample covariance.
 * Long-only weights; no leverage.
 */
export function analyzeCovarianceRisk(inputs: CovarianceRiskInput[]): CovarianceRiskReport | null {
  const usable = inputs.filter((item) => item.closes.length >= 40 && item.weightPercent > 0);
  if (usable.length < 2) return null;

  const returnSeries = usable.map((item) => returnsFromCloses(item.closes.slice(-126)));
  const n = Math.min(...returnSeries.map((series) => series.length));
  if (n < 30) return null;
  const aligned = returnSeries.map((series) => series.slice(-n));
  const k = aligned.length;
  const means = aligned.map((series) => mean(series));

  // covariance matrix (daily)
  const cov: number[][] = Array.from({ length: k }, () => Array.from({ length: k }, () => 0));
  for (let i = 0; i < k; i += 1) {
    for (let j = i; j < k; j += 1) {
      let sum = 0;
      for (let t = 0; t < n; t += 1) {
        sum += (aligned[i][t] - means[i]) * (aligned[j][t] - means[j]);
      }
      const value = sum / Math.max(1, n - 1);
      cov[i][j] = value;
      cov[j][i] = value;
    }
  }

  const weights = usable.map((item) => item.weightPercent / 100);
  const weightSum = weights.reduce((a, b) => a + b, 0) || 1;
  const w = weights.map((value) => value / weightSum);

  // portfolio variance
  let variance = 0;
  for (let i = 0; i < k; i += 1) {
    for (let j = 0; j < k; j += 1) {
      variance += w[i] * w[j] * cov[i][j];
    }
  }
  const volDaily = Math.sqrt(Math.max(0, variance));
  const portfolioVolPercent = volDaily * Math.sqrt(252) * 100;

  // marginal risk = (cov * w)_i / sigma
  const contributions = usable.map((item, i) => {
    let covW = 0;
    for (let j = 0; j < k; j += 1) covW += cov[i][j] * w[j];
    const marginal = volDaily > 0 ? covW / volDaily : 0;
    const riskContribution = volDaily > 0 ? (w[i] * covW) / variance : 0;
    return {
      symbol: item.symbol,
      name: item.name,
      weightPercent: Number((w[i] * 100).toFixed(2)),
      marginalRiskPercent: Number((marginal * Math.sqrt(252) * 100).toFixed(2)),
      riskContributionPercent: Number((riskContribution * 100).toFixed(2)),
    };
  }).sort((a, b) => b.riskContributionPercent - a.riskContributionPercent);

  // average pairwise correlation
  let corrSum = 0;
  let corrCount = 0;
  for (let i = 0; i < k; i += 1) {
    for (let j = i + 1; j < k; j += 1) {
      const denom = Math.sqrt(Math.max(0, cov[i][i]) * Math.max(0, cov[j][j]));
      if (denom > 0) {
        corrSum += cov[i][j] / denom;
        corrCount += 1;
      }
    }
  }
  const pairwiseAvgCorrelation = corrCount ? corrSum / corrCount : 0;

  return {
    portfolioVolPercent: Number(portfolioVolPercent.toFixed(2)),
    contributions,
    pairwiseAvgCorrelation: Number(pairwiseAvgCorrelation.toFixed(2)),
    summary: `组合年化波动约 ${portfolioVolPercent.toFixed(1)}% · 平均相关 ${pairwiseAvgCorrelation.toFixed(2)} · 最大风险贡献 ${contributions[0]?.symbol ?? '—'} ${contributions[0]?.riskContributionPercent.toFixed(1) ?? 0}%`,
  };
}

export function buildCovarianceInputsFromSnapshot(
  snapshot: PaperSnapshot,
  historyBySymbol: Map<MarketSymbol, number[]>,
  marks: Map<MarketSymbol, PaperMark>,
): CovarianceRiskInput[] {
  return snapshot.positions.flatMap((position) => {
    const closes = historyBySymbol.get(position.symbol);
    const mark = marks.get(position.symbol);
    if (!closes || !mark) return [];
    return [{
      symbol: position.symbol,
      name: position.name,
      weightPercent: position.weightPercent,
      closes,
      mark,
    }];
  });
}
