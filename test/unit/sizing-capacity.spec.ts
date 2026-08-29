import {
  estimateCapacity,
  suggestKellySize,
} from '../../client/src/features/research-workspace/sizing-capacity';
import type { MarketChartPoint } from '../../shared/market-research.interface';

describe('sizing and capacity', () => {
  it('returns zero Kelly when edge is negative', () => {
    const kelly = suggestKellySize({
      outOfSampleCagrPercent: 1,
      outOfSampleVolatilityPercent: 20,
      cashYieldPercent: 3,
      maxSingleTradePct: 20,
    });
    expect(kelly.recommendedPercent).toBe(0);
    expect(kelly.fullKellyPercent).toBe(0);
  });

  it('caps Kelly by sandbox single-trade limit', () => {
    const kelly = suggestKellySize({
      outOfSampleCagrPercent: 18,
      outOfSampleVolatilityPercent: 12,
      cashYieldPercent: 2,
      maxSingleTradePct: 10,
    });
    expect(kelly.halfKellyPercent).toBeGreaterThan(10);
    expect(kelly.recommendedPercent).toBe(10);
    expect(kelly.cappedBySandbox).toBe(true);
  });

  it('estimates ADV participation from price series volume', () => {
    const series: MarketChartPoint[] = Array.from({ length: 40 }, (_, index) => ({
      date: `2026-01-${String((index % 28) + 1).padStart(2, '0')}`,
      open: 4,
      high: 4.1,
      low: 3.9,
      close: 4,
      volume: 10_000_000,
    }));
    const capacity = estimateCapacity(series, 1_000_000);
    expect(capacity.averageDailyAmount).toBe(40_000_000);
    expect(capacity.participationOnePercentNotional).toBe(400_000);
    expect(capacity.virtualCapitalShareOfAdvPercent).toBeCloseTo(2.5, 5);
    expect(capacity.warning).toContain('2.5%');
  });
});
