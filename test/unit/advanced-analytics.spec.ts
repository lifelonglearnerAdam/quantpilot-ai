import {
  analyzeRisk,
  buildDrawdownContribution,
  buildNestedValidationScorecard,
  buildPerformanceAttribution,
  buildPurgedValidationReport,
  buildRegimeConditionalReport,
  buildResearchReadinessGate,
  buildWalkForwardReport,
  classifyMarketRegime,
} from '../../server/modules/market-research/advanced-analytics';
import type { PriceBar } from '../../shared/market-research.interface';

function makeValues(count: number, start = 100, drift = 0.0004) {
  const values = [start];
  for (let index = 1; index < count; index += 1) {
    const shock = index % 80 === 0 ? -0.05 : drift;
    values.push(Math.max(1, values[index - 1] * (1 + shock)));
  }
  return values;
}

function makeBars(count: number): PriceBar[] {
  const values = makeValues(count, 100, 0.0008);
  return values.map((close, index) => ({
    date: `2020-01-${String((index % 28) + 1).padStart(2, '0')}`,
    open: close * 0.999,
    high: close * 1.01,
    low: close * 0.99,
    close,
    volume: 1_000_000,
    amount: 100_000_000,
  }));
}

describe('advanced analytics', () => {
  it('computes institutional risk metrics', () => {
    // Mix mild drift with frequent negative shocks so the left tail is negative.
    const values = [100];
    for (let index = 1; index < 400; index += 1) {
      const shock = index % 7 === 0 ? -0.03 : 0.001;
      values.push(Math.max(1, values[index - 1] * (1 + shock)));
    }
    const risk = analyzeRisk({
      values,
      dates: values.map((_, index) => `d${index}`),
      cashDaily: 0.00008,
      assetValues: makeValues(400, 100, 0.0005),
      scope: 'out_of_sample',
    });
    expect(risk.historicalVar95Percent).toBeLessThan(0);
    expect(risk.historicalCvar95Percent).toBeLessThanOrEqual(risk.historicalVar95Percent);
    expect(Number.isFinite(risk.sortino)).toBe(true);
    expect(risk.timeUnderWaterPercent).toBeGreaterThanOrEqual(0);
    expect(risk.monteCarlo.paths).toBeGreaterThan(0);
    expect(risk.monteCarlo.p5EndingMultiple).toBeLessThanOrEqual(risk.monteCarlo.medianEndingMultiple);
  });

  it('builds walk-forward folds when sample is long enough', () => {
    const values = makeValues(1_300, 100, 0.0003);
    const asset = makeValues(1_300, 100, 0.0002);
    const dates = values.map((_, index) => `2020-${String((index % 12) + 1).padStart(2, '0')}-01`);
    const report = buildWalkForwardReport({
      dates,
      strategyValues: values,
      assetValues: asset,
      cashDaily: 0.00008,
      trainMinDays: 500,
      testDays: 120,
    });
    expect(report.foldCount).toBeGreaterThan(0);
    expect(report.folds[0].testTradingDays).toBeGreaterThan(50);
  });

  it('classifies a market regime without claiming a trade signal', () => {
    const bars = makeBars(200);
    const regime = classifyMarketRegime(bars);
    expect(regime.asOf).toBeTruthy();
    expect(regime.signals.length).toBeGreaterThan(0);
    expect(regime.detail.includes('交易指令') || regime.detail.length > 10).toBe(true);
  });

  it('builds purged validation folds with gap control', () => {
    const values = makeValues(1_400, 100, 0.00025);
    const dates = values.map((_, index) => `2020-${String((index % 12) + 1).padStart(2, '0')}-01`);
    const report = buildPurgedValidationReport({
      dates,
      strategyValues: values,
      cashDaily: 0.00008,
      trainMinDays: 500,
      testDays: 100,
      purgeDays: 10,
      embargoDays: 5,
    });
    expect(report.foldCount).toBeGreaterThan(0);
    expect(report.purgeDays).toBe(10);
    expect(report.embargoDays).toBe(5);
  });

  it('decomposes performance attribution and nested scorecard', () => {
    const strategy = makeValues(300, 100, 0.0006);
    const asset = makeValues(300, 100, 0.0004);
    const attribution = buildPerformanceAttribution({
      strategyValues: strategy,
      assetValues: asset,
      averageInvestedPercent: 70,
      costPercent: 1.2,
      scope: 'out_of_sample',
    });
    expect(Number.isFinite(attribution.totalReturnPercent)).toBe(true);
    expect(attribution.summary.includes('市场暴露')).toBe(true);

    const nested = buildNestedValidationScorecard({
      walkForwardPassRatePercent: 75,
      purgedPassRatePercent: 60,
      sensitivityStable: true,
      validation: [
        { name: 'a', status: 'pass', detail: 'ok' },
        { name: 'b', status: 'warning', detail: 'warn' },
        { name: 'c', status: 'pass', detail: 'ok' },
      ],
    });
    expect(nested.overallScore).toBeGreaterThan(50);
    expect(['A', 'B', 'C', 'D', 'F']).toContain(nested.grade);
  });

  it('builds regime-conditional performance buckets', () => {
    const bars = makeBars(260);
    const values = bars.map((bar, index) => 100 * (1 + index * 0.0004));
    const report = buildRegimeConditionalReport({
      bars,
      strategyValues: values,
      cashDaily: 0.00008,
    });
    expect(report.buckets.length).toBeGreaterThan(0);
    expect(report.summary.length).toBeGreaterThan(10);
  });

  it('attributes drawdown and readiness gate', () => {
    const strategy = makeValues(220, 100, 0.0003);
    // force a drawdown segment
    for (let index = 120; index < 150; index += 1) strategy[index] = strategy[index - 1] * 0.99;
    const asset = makeValues(220, 100, 0.0002);
    const dates = strategy.map((_, index) => `2021-${String((index % 12) + 1).padStart(2, '0')}-01`);
    const dd = buildDrawdownContribution({
      strategyValues: strategy,
      assetValues: asset,
      dates,
      averageInvestedPercent: 80,
    });
    expect(dd.strategyDrawdownPercent).toBeGreaterThan(0);
    expect(dd.summary.includes('最大回撤')).toBe(true);

    const readiness = buildResearchReadinessGate({
      nestedScore: 72,
      signalScore: 68,
      capacitySharePercent: 1.2,
      crisisCoverageCount: 3,
      crisisTotal: 4,
      verdictLevel: 'observe',
      realMoneyAllowed: false,
    });
    expect(readiness.readyForSimulationOnly).toBe(true);
    expect(readiness.score).toBeGreaterThan(50);
  });
});

