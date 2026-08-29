import { buildStrategyEnsemble } from '../../client/src/features/research-workspace/ensemble';
import type { StrategyComparisonReport } from '../../shared/market-research.interface';
import { analyzeRisk } from '../../server/modules/market-research/advanced-analytics';

describe('ensemble and confidence intervals', () => {
  it('vetoes weak strategies and normalizes remaining weights', () => {
    const report = {
      generatedAt: new Date().toISOString(),
      symbol: 'CSI300',
      startDate: '2016-01-01',
      endDate: '2026-07-17',
      bestByOosCagr: 'A',
      bestByRiskAdjusted: 'B',
      disclosure: 'test',
      rows: [
        {
          strategyId: 'buy_hold',
          strategyName: '买入持有',
          outOfSampleCagrPercent: 8,
          outOfSampleMaxDrawdownPercent: 20,
          outOfSampleSharpe: 0.8,
          versusAssetOosCagrPercent: 0,
          versusGoldOosCagrPercent: 1,
          walkForwardPassRatePercent: 70,
          historicalVar95Percent: -1.5,
          verdictLevel: 'observe',
          verdictTitle: '观察',
        },
        {
          strategyId: 'sma_20_60',
          strategyName: '双均线',
          outOfSampleCagrPercent: -2,
          outOfSampleMaxDrawdownPercent: 25,
          outOfSampleSharpe: -0.2,
          versusAssetOosCagrPercent: -3,
          versusGoldOosCagrPercent: -4,
          walkForwardPassRatePercent: 10,
          historicalVar95Percent: -2,
          verdictLevel: 'reject',
          verdictTitle: '否决',
        },
        {
          strategyId: 'monthly_50_30_20',
          strategyName: '平衡',
          outOfSampleCagrPercent: 6,
          outOfSampleMaxDrawdownPercent: 15,
          outOfSampleSharpe: 0.6,
          versusAssetOosCagrPercent: -1,
          versusGoldOosCagrPercent: 0.5,
          walkForwardPassRatePercent: 55,
          historicalVar95Percent: -1.2,
          verdictLevel: 'insufficient',
          verdictTitle: '不足',
        },
      ],
    } as StrategyComparisonReport;

    const ensemble = buildStrategyEnsemble(report);
    expect(ensemble.activeCount).toBe(2);
    const vetoed = ensemble.members.find((item) => item.strategyId === 'sma_20_60');
    expect(vetoed?.vetoed).toBe(true);
    const weightSum = ensemble.members.reduce((sum, item) => sum + item.weightPercent, 0);
    expect(weightSum).toBeGreaterThan(99);
    expect(weightSum).toBeLessThan(101);
  });

  it('includes block-bootstrap confidence intervals in risk analytics', () => {
    const values = [100];
    for (let index = 1; index < 180; index += 1) {
      const shock = index % 8 === 0 ? -0.02 : 0.0015;
      values.push(Math.max(1, values[index - 1] * (1 + shock)));
    }
    const risk = analyzeRisk({
      values,
      dates: values.map((_, index) => `d${index}`),
      cashDaily: 0.00008,
      scope: 'out_of_sample',
    });
    expect(risk.confidence.length).toBeGreaterThan(0);
    const cagr = risk.confidence.find((item) => item.metric === 'cagr');
    expect(cagr).toBeTruthy();
    expect(cagr!.lower95).toBeLessThanOrEqual(cagr!.upper95);
  });
});
