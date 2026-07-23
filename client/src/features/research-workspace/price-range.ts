import type { MarketChartPoint } from '@shared/market-research.interface';

export type MarketPriceRange = '1w' | '1m' | '1y' | '5y' | '10y' | 'all';

export interface MarketReferenceLevels {
  previousHigh: number;
  previousLow: number;
  currentClose: number;
  target: number;
  risk: number;
  atr: number;
}

export const MARKET_PRICE_RANGES: ReadonlyArray<{
  id: MarketPriceRange;
  label: string;
}> = [
  { id: '1w', label: '近一周' },
  { id: '1m', label: '近一月' },
  { id: '1y', label: '近一年' },
  { id: '5y', label: '近五年' },
  { id: '10y', label: '近十年' },
  { id: 'all', label: '全历史' },
];

/** Build transparent, volatility-based reference levels for the latest daily bar. */
export function calculateMarketReferenceLevels(series: MarketChartPoint[]): MarketReferenceLevels | null {
  if (series.length < 2) return null;
  const current = series.at(-1);
  const previous = series.at(-2);
  if (!current || !previous) return null;

  const start = Math.max(1, series.length - 14);
  const trueRanges = series.slice(start).map((point, offset) => {
    const previousClose = series[start + offset - 1]?.close ?? point.open;
    return Math.max(point.high - point.low, Math.abs(point.high - previousClose), Math.abs(point.low - previousClose));
  });
  const atr = trueRanges.reduce((sum, value) => sum + value, 0) / trueRanges.length;
  const currentClose = current.close;
  return {
    previousHigh: previous.high,
    previousLow: previous.low,
    currentClose,
    target: currentClose + atr,
    risk: Math.max(0, currentClose - atr),
    atr,
  };
}

function rangeStartDate(
  lastDate: string,
  range: Exclude<MarketPriceRange, 'all'>,
) {
  const date = new Date(`${lastDate}T00:00:00Z`);
  if (range === '1w') date.setUTCDate(date.getUTCDate() - 7);
  if (range === '1m') date.setUTCMonth(date.getUTCMonth() - 1);
  if (range === '1y') date.setUTCFullYear(date.getUTCFullYear() - 1);
  if (range === '5y') date.setUTCFullYear(date.getUTCFullYear() - 5);
  if (range === '10y') date.setUTCFullYear(date.getUTCFullYear() - 10);
  return date.toISOString().slice(0, 10);
}

/** Filter ascending daily bars by a calendar range ending on the last bar. */
export function filterPriceSeriesByRange(
  series: MarketChartPoint[],
  range: MarketPriceRange,
) {
  if (range === 'all' || series.length === 0) return series;
  const lastDate = series.at(-1)?.date;
  if (!lastDate) return series;
  const startDate = rangeStartDate(lastDate, range);
  return series.filter((point) => point.date >= startDate);
}
