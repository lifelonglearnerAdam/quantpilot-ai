import { runTeachingSimulation } from '../../client/src/features/starter-lab/simulation';
import type {
  HoldingHorizon,
  InvestmentPriority,
  ResearchMarket,
} from '../../client/src/features/starter-lab/types';

describe('starter teaching simulation', () => {
  const markets: ResearchMarket[] = ['cn', 'hk', 'us', 'global'];
  const priorities: InvestmentPriority[] = ['protect', 'balanced', 'growth'];
  const horizons: HoldingHorizon[] = ['months', 'years', 'long-term'];

  it.each(markets.flatMap((market) => priorities.flatMap((priority) => horizons.map((horizon) => ({
    market,
    priority,
    horizon,
  })))))('produces a finite, explainable result for $market / $priority / $horizon', ({
    market,
    priority,
    horizon,
  }) => {
    const result = runTeachingSimulation({
      market,
      priority,
      horizon,
      virtualCapital: 100_000,
      maxDrawdown: 15,
    });

    expect(Number.isFinite(result.totalReturn)).toBe(true);
    expect(Number.isFinite(result.benchmarkReturn)).toBe(true);
    expect(Number.isFinite(result.sharpe)).toBe(true);
    expect(result.finalValue).toBeGreaterThan(0);
    expect(result.worstValue).toBeGreaterThan(0);
    expect(result.maxDrawdown).toBeGreaterThanOrEqual(0);
    expect(result.maxDrawdown).toBeLessThan(100);
    expect(result.health).toHaveLength(7);
    expect(result.challengeReasons.length).toBeGreaterThanOrEqual(3);
    expect(result.conclusion).toContain('不适合直接使用真钱');
  });

  it('is deterministic and keeps the selected virtual capital as the starting point', () => {
    const answers = {
      market: 'cn' as const,
      priority: 'balanced' as const,
      horizon: 'years' as const,
      virtualCapital: 500_000,
      maxDrawdown: 20,
    };

    const first = runTeachingSimulation(answers);
    const second = runTeachingSimulation(answers);

    expect(first).toEqual(second);
    expect(first.points[0].strategyValue).toBe(500_000);
    expect(first.points[0].benchmarkValue).toBe(500_000);
  });
});
