import type { EarningsFeed, MarketChartPoint } from '@shared/market-research.interface';

export interface EventStudyBucket {
  window: string;
  averageReturnPercent: number;
  positiveRatePercent: number;
  sampleCount: number;
}

export interface EventStudyReport {
  eventCount: number;
  buckets: EventStudyBucket[];
  summary: string;
}

function returnBetween(series: MarketChartPoint[], fromDate: string, toDate: string) {
  const start = series.find((bar) => bar.date >= fromDate);
  const end = [...series].reverse().find((bar) => bar.date <= toDate);
  if (!start || !end || start.close <= 0) return null;
  return (end.close / start.close - 1) * 100;
}

function shiftDate(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/**
 * Crude event study around filing dates using price path only.
 * Not a causal claim; exploratory diagnostics.
 */
export function buildEventStudy(
  priceSeries: MarketChartPoint[],
  earnings: EarningsFeed | null,
): EventStudyReport {
  const events = (earnings?.companies ?? [])
    .map((company) => company.latestReport?.filedAt)
    .filter((value): value is string => Boolean(value));

  if (!events.length || priceSeries.length < 40) {
    return {
      eventCount: 0,
      buckets: [],
      summary: '无可用申报日或价格样本不足，事件研究不可用。',
    };
  }

  const windows = [
    { key: '[-5,-1]', start: -5, end: -1 },
    { key: '[0,1]', start: 0, end: 1 },
    { key: '[2,10]', start: 2, end: 10 },
  ];

  const buckets = windows.map((window) => {
    const returns: number[] = [];
    events.forEach((filedAt) => {
      const from = shiftDate(filedAt, window.start);
      const to = shiftDate(filedAt, window.end);
      const value = returnBetween(priceSeries, from, to);
      if (value !== null && Number.isFinite(value)) returns.push(value);
    });
    const averageReturnPercent = returns.length
      ? returns.reduce((sum, value) => sum + value, 0) / returns.length
      : 0;
    const positiveRatePercent = returns.length
      ? (returns.filter((value) => value > 0).length / returns.length) * 100
      : 0;
    return {
      window: window.key,
      averageReturnPercent: Number(averageReturnPercent.toFixed(2)),
      positiveRatePercent: Number(positiveRatePercent.toFixed(1)),
      sampleCount: returns.length,
    };
  });

  return {
    eventCount: events.length,
    buckets,
    summary: `围绕 ${events.length} 个申报日的价格窗口收益（探索性，非因果）。`,
  };
}
