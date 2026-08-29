import { analyzeRiskBudget } from '../../client/src/features/paper-trading/risk-budget';
import type { PaperSnapshot } from '../../client/src/features/paper-trading/types';
import { buildSignalQualityCard } from '../../client/src/features/research-workspace/signal-quality';
import type { BacktestResult, MarketSymbol } from '../../shared/market-research.interface';

describe('risk budget and signal quality', () => {
  it('flags budget breaches', () => {
    const snapshot = {
      account: {
        virtualOnly: true as const,
        baseCurrency: 'CNY' as const,
        cash: 2_000,
        initialCapital: 100_000,
        feeBps: 10,
        positions: {},
        orders: [],
        realizedPnl: 0,
        dayStartEquity: 100_000,
        dayStartDate: '2026-07-23',
        updatedAt: new Date().toISOString(),
      },
      positions: [{
        symbol: 'CSI300' as MarketSymbol,
        name: '沪深300',
        quantity: 1,
        avgPrice: 4,
        marketPrice: 4,
        marketValue: 95_000,
        costBasis: 90_000,
        unrealizedPnl: 5_000,
        unrealizedPnlPct: 5,
        weightPercent: 95,
        markDate: '2026-07-23',
        provider: 'eastmoney',
      }],
      equity: 100_000,
      marketValue: 95_000,
      unrealizedPnl: 5_000,
      dayPnl: -4_500,
      dayPnlPct: -4.5,
      openRiskPercent: 95,
      cashPercent: 2,
    } satisfies PaperSnapshot;

    const budget = analyzeRiskBudget(snapshot, {
      maxSingleNamePercent: 40,
      maxGrossExposurePercent: 90,
      minCashPercent: 5,
      maxDayLossPercent: 3,
    });
    expect(budget.breachCount).toBeGreaterThanOrEqual(3);
    expect(budget.summary.includes('触发')).toBe(true);
  });

  it('scores signal quality from nested/WF/IC inputs', () => {
    const result = {
      nestedValidation: {
        walkForwardPassRatePercent: 80,
        purgedPassRatePercent: 70,
        sensitivityStable: true,
        antiOverfitPassCount: 8,
        antiOverfitTotal: 10,
        overallScore: 78,
        grade: 'B',
        summary: 'ok',
      },
      walkForward: { passRatePercent: 80 },
      purgedValidation: { passRatePercent: 70 },
      factorAnalysis: {
        icMetrics: [
          { icMean: 0.03 },
          { icMean: -0.01 },
        ],
      },
      marketRegime: {
        label: 'risk_on_trend',
        title: '风险开启',
      },
    } as unknown as BacktestResult;

    const card = buildSignalQualityCard(result);
    expect(card.score).toBeGreaterThan(50);
    expect(['A', 'B', 'C', 'D', 'F']).toContain(card.grade);
    expect(card.bullets.length).toBeGreaterThan(3);
  });
});
