import { analyzePaperBookRisk, buildAllocationTemplate } from '../../client/src/features/paper-trading/portfolio-risk';
import type { PaperMark, PaperSnapshot } from '../../client/src/features/paper-trading/types';
import type { MarketSymbol } from '../../shared/market-research.interface';

function mark(symbol: MarketSymbol, price: number): PaperMark {
  return {
    symbol,
    name: symbol,
    price,
    date: '2026-07-23',
    provider: 'eastmoney',
  };
}

describe('portfolio risk and allocator', () => {
  it('flags concentrated books', () => {
    const snapshot = {
      account: {
        virtualOnly: true as const,
        baseCurrency: 'CNY' as const,
        cash: 5_000,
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
        quantity: 1000,
        avgPrice: 4,
        marketPrice: 4.2,
        marketValue: 90_000,
        costBasis: 80_000,
        unrealizedPnl: 10_000,
        unrealizedPnlPct: 12.5,
        weightPercent: 90,
        markDate: '2026-07-23',
        provider: 'eastmoney',
      }],
      equity: 100_000,
      marketValue: 90_000,
      unrealizedPnl: 10_000,
      dayPnl: -4_000,
      dayPnlPct: -4,
      openRiskPercent: 90,
      cashPercent: 10,
    } satisfies PaperSnapshot;

    const risk = analyzePaperBookRisk(snapshot);
    expect(risk.topWeightPercent).toBe(90);
    expect(risk.warnings.some((item) => item.includes('集中'))).toBe(true);
    expect(risk.warnings.some((item) => item.includes('日内'))).toBe(true);
  });

  it('builds balanced allocation when marks exist', () => {
    const marks = new Map<MarketSymbol, PaperMark>([
      ['CSI300', mark('CSI300', 4)],
      ['GOLD_ETF', mark('GOLD_ETF', 5)],
      ['SSE50', mark('SSE50', 3)],
    ]);
    const balanced = buildAllocationTemplate('balanced_503020', marks);
    expect(balanced?.legs).toHaveLength(2);
    expect(balanced?.cashPercent).toBe(20);
    expect(balanced?.legs[0].targetPercent + balanced!.legs[1].targetPercent).toBe(80);
  });
});
