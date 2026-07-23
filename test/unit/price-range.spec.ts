import type { MarketChartPoint } from '../../shared/market-research.interface';
import { calculateMarketReferenceLevels, filterPriceSeriesByRange } from '../../client/src/features/research-workspace/price-range';

function dailySeries(startDate: string, count: number): MarketChartPoint[] {
  const start = new Date(`${startDate}T00:00:00Z`);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + index);
    const value = 100 + index;
    return {
      date: date.toISOString().slice(0, 10),
      open: value,
      high: value,
      low: value,
      close: value,
      volume: index,
    };
  });
}

describe('market price chart ranges', () => {
  const series = dailySeries('2010-01-01', 6_000);

  it('returns progressively smaller windows from ten years to one week', () => {
    const oneWeek = filterPriceSeriesByRange(series, '1w');
    const oneMonth = filterPriceSeriesByRange(series, '1m');
    const oneYear = filterPriceSeriesByRange(series, '1y');
    const fiveYears = filterPriceSeriesByRange(series, '5y');
    const tenYears = filterPriceSeriesByRange(series, '10y');

    expect(oneWeek.length).toBeLessThan(oneMonth.length);
    expect(oneMonth.length).toBeLessThan(oneYear.length);
    expect(oneYear.length).toBeLessThan(fiveYears.length);
    expect(fiveYears.length).toBeLessThan(tenYears.length);
    expect(oneWeek[0].date).not.toBe(tenYears[0].date);
    expect(oneWeek.at(-1)?.date).toBe(series.at(-1)?.date);
  });

  it('uses all available history when the requested range exceeds coverage', () => {
    const shortSeries = dailySeries('2025-01-01', 20);
    expect(filterPriceSeriesByRange(shortSeries, '10y')).toEqual(shortSeries);
    expect(filterPriceSeriesByRange(shortSeries, 'all')).toEqual(shortSeries);
  });

  it('calculates prior-session levels and ATR scenario bands', () => {
    const shortSeries = [
      { date: '2025-01-01', open: 10, high: 11, low: 9, close: 10, volume: 1 },
      { date: '2025-01-02', open: 10, high: 12, low: 9, close: 11, volume: 1 },
    ];
    expect(calculateMarketReferenceLevels(shortSeries)).toEqual({
      previousHigh: 11,
      previousLow: 9,
      currentClose: 11,
      target: 14,
      risk: 8,
      atr: 3,
    });
  });
});
