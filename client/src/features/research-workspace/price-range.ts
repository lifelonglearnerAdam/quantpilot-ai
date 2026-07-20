import type { MarketChartPoint } from '@shared/market-research.interface';

export type MarketPriceRange = '1w' | '1m' | '1y' | '5y' | '10y' | 'all';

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
