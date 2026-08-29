import { optimizePaperAllocation } from '../../client/src/features/paper-trading/optimizer';
import { analyzePaperTca } from '../../client/src/features/paper-trading/tca';
import type { PaperAccount } from '../../client/src/features/paper-trading/types';
import type { MarketSymbol } from '../../shared/market-research.interface';

function closes(start: number, drift: number, count = 80) {
  const values = [start];
  for (let index = 1; index < count; index += 1) {
    values.push(values[index - 1] * (1 + drift + (index % 9 === 0 ? -0.01 : 0.002)));
  }
  return values;
}

describe('optimizer and paper TCA', () => {
  it('builds inverse-vol and mean-variance sleeves', () => {
    const series = [
      {
        symbol: 'CSI300' as MarketSymbol,
        name: '沪深300',
        mark: { symbol: 'CSI300' as MarketSymbol, name: '沪深300', price: 4, date: '2026-07-23', provider: 'eastmoney' },
        closes: closes(100, 0.0004),
      },
      {
        symbol: 'GOLD_ETF' as MarketSymbol,
        name: '黄金',
        mark: { symbol: 'GOLD_ETF' as MarketSymbol, name: '黄金', price: 5, date: '2026-07-23', provider: 'eastmoney' },
        closes: closes(100, 0.0002),
      },
      {
        symbol: 'SSE50' as MarketSymbol,
        name: '上证50',
        mark: { symbol: 'SSE50' as MarketSymbol, name: '上证50', price: 3, date: '2026-07-23', provider: 'eastmoney' },
        closes: closes(100, 0.0005),
      },
    ];
    const inv = optimizePaperAllocation(series, 'inverse_vol', 20);
    const mv = optimizePaperAllocation(series, 'mean_variance', 20);
    expect(inv?.legs.length).toBeGreaterThan(0);
    expect(mv?.legs.length).toBeGreaterThan(0);
    const invSum = inv!.legs.reduce((sum, leg) => sum + leg.targetPercent, 0);
    expect(invSum).toBeGreaterThan(70);
    expect(invSum).toBeLessThanOrEqual(80.5);
  });

  it('summarizes paper transaction costs', () => {
    const account: PaperAccount = {
      virtualOnly: true,
      baseCurrency: 'CNY',
      cash: 80_000,
      initialCapital: 100_000,
      feeBps: 10,
      positions: {},
      orders: [
        {
          id: '1',
          createdAt: new Date().toISOString(),
          symbol: 'CSI300',
          name: '沪深300',
          side: 'buy',
          qtyMode: 'notional',
          fillMode: 'last_close',
          requestedShares: null,
          requestedNotional: 10_000,
          requestedPercent: null,
          limitPrice: null,
          filledShares: 2500,
          fillPrice: 4,
          notional: 10_000,
          fee: 10,
          status: 'filled',
          virtualOnly: true,
          markSource: 'test',
        },
        {
          id: '2',
          createdAt: new Date().toISOString(),
          symbol: 'CSI300',
          name: '沪深300',
          side: 'sell',
          qtyMode: 'shares',
          fillMode: 'last_close',
          requestedShares: 1000,
          requestedNotional: null,
          requestedPercent: null,
          limitPrice: null,
          filledShares: 1000,
          fillPrice: 4.2,
          notional: 4_200,
          fee: 4.2,
          status: 'filled',
          virtualOnly: true,
          markSource: 'test',
        },
        {
          id: '3',
          createdAt: new Date().toISOString(),
          symbol: 'GOLD_ETF',
          name: '黄金',
          side: 'buy',
          qtyMode: 'percent',
          fillMode: 'last_close',
          requestedShares: null,
          requestedNotional: null,
          requestedPercent: 50,
          limitPrice: null,
          filledShares: 0,
          fillPrice: 5,
          notional: 0,
          fee: 0,
          status: 'rejected',
          rejectReason: 'paused',
          virtualOnly: true,
          markSource: 'test',
        },
      ],
      realizedPnl: 0,
      dayStartEquity: 100_000,
      dayStartDate: '2026-07-23',
      updatedAt: new Date().toISOString(),
    };
    const tca = analyzePaperTca(account);
    expect(tca.fillCount).toBe(2);
    expect(tca.rejectCount).toBe(1);
    expect(tca.totalFees).toBeCloseTo(14.2, 5);
    expect(tca.winRatePercent).toBe(100);
  });
});
