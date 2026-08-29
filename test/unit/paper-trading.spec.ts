import {
  applyBacktestTargetDraft,
  applyMultiLegTargetDraft,
  buildMarkMap,
  markAccount,
  placePaperOrder,
  resetPaperAccount,
} from '../../client/src/features/paper-trading/engine';
import type { PlaceOrderInput } from '../../client/src/features/paper-trading/types';
import type { MarketOverview } from '../../shared/market-research.interface';

function markInput(overrides: Partial<PlaceOrderInput> = {}): PlaceOrderInput {
  return {
    symbol: 'CSI300',
    name: '沪深300 ETF',
    side: 'buy',
    qtyMode: 'notional',
    notional: 10_000,
    mark: {
      symbol: 'CSI300',
      name: '沪深300 ETF',
      price: 4,
      date: '2026-07-23',
      provider: 'eastmoney',
    },
    maxSingleTradePct: 20,
    maxDailyLossPct: 3,
    emergencyPaused: false,
    ...overrides,
  };
}

describe('paper trading engine', () => {
  it('fills a virtual buy and tracks position', () => {
    const account = resetPaperAccount(100_000, 10);
    const result = placePaperOrder(account, markInput());
    expect(result.ok).toBe(true);
    expect(result.account.positions.CSI300.quantity).toBe(2500);
    expect(result.account.cash).toBeLessThan(100_000);
    expect(result.order.status).toBe('filled');
  });

  it('rejects when emergency paused', () => {
    const account = resetPaperAccount(100_000, 10);
    const result = placePaperOrder(account, markInput({ emergencyPaused: true }));
    expect(result.ok).toBe(false);
    expect(result.order.status).toBe('rejected');
    expect(result.account.positions.CSI300).toBeUndefined();
  });

  it('rejects oversize single trade', () => {
    const account = resetPaperAccount(100_000, 10);
    const result = placePaperOrder(account, markInput({
      qtyMode: 'percent',
      percent: 50,
      maxSingleTradePct: 10,
    }));
    expect(result.ok).toBe(false);
    expect(result.message).toContain('单次上限');
  });

  it('rejects sell without inventory', () => {
    const account = resetPaperAccount(100_000, 10);
    const result = placePaperOrder(account, markInput({ side: 'sell', qtyMode: 'shares', shares: 10 }));
    expect(result.ok).toBe(false);
    expect(result.message).toContain('可卖');
  });

  it('marks positions from overview', () => {
    const bought = placePaperOrder(
      resetPaperAccount(100_000, 0),
      markInput({ notional: 40_000, maxSingleTradePct: 50 }),
    ).account;
    expect(bought.positions.CSI300).toBeDefined();
    const overview = {
      generatedAt: new Date().toISOString(),
      snapshots: [{
        symbol: 'CSI300',
        name: '沪深300 ETF',
        date: '2026-07-23',
        fetchedAt: new Date().toISOString(),
        close: 5,
        dailyChangePercent: 1,
        twentyDayChangePercent: 2,
        oneYearChangePercent: 10,
        provider: 'eastmoney',
        sourceUrl: null,
        status: 'available' as const,
      }],
      disclosure: 'test',
      autoRefresh: {
        enabled: true,
        intervalMinutes: 10,
        nextRefreshAt: new Date().toISOString(),
        sourceMode: 'public_daily' as const,
      },
    } satisfies MarketOverview;
    const snapshot = markAccount(bought, buildMarkMap(overview));
    expect(snapshot.marketValue).toBeGreaterThan(0);
    expect(snapshot.positions[0].unrealizedPnl).toBeGreaterThan(0);
  });

  it('imports backtest target as a full replace draft', () => {
    const seeded = placePaperOrder(resetPaperAccount(100_000, 0), markInput({
      symbol: 'GOLD_ETF',
      name: '黄金 ETF',
      notional: 20_000,
      mark: {
        symbol: 'GOLD_ETF',
        name: '黄金 ETF',
        price: 5,
        date: '2026-07-23',
        provider: 'eastmoney',
      },
      maxSingleTradePct: 50,
    })).account;
    expect(seeded.positions.GOLD_ETF).toBeDefined();

    const imported = applyBacktestTargetDraft({
      virtualCapital: 100_000,
      feeBps: 0,
      symbol: 'CSI300',
      name: '沪深300 ETF',
      targetPercent: 50,
      mark: {
        symbol: 'CSI300',
        name: '沪深300 ETF',
        price: 4,
        date: '2026-07-23',
        provider: 'eastmoney',
      },
      emergencyPaused: false,
      sourceLabel: '回测导入 · test',
    });

    expect(imported.ok).toBe(true);
    expect(imported.account.positions.GOLD_ETF).toBeUndefined();
    expect(imported.account.positions.CSI300.quantity).toBe(12_500);
    expect(imported.order.markSource).toContain('回测导入');
  });

  it('rejects backtest import while paused', () => {
    const imported = applyBacktestTargetDraft({
      virtualCapital: 100_000,
      symbol: 'CSI300',
      name: '沪深300 ETF',
      targetPercent: 40,
      mark: {
        symbol: 'CSI300',
        name: '沪深300 ETF',
        price: 4,
        date: '2026-07-23',
        provider: 'eastmoney',
      },
      emergencyPaused: true,
      sourceLabel: '回测导入 · test',
    });
    expect(imported.ok).toBe(false);
    expect(imported.message).toContain('紧急暂停');
  });

  it('imports multi-leg rotation targets and replaces the book', () => {
    const seeded = placePaperOrder(resetPaperAccount(100_000, 0), markInput({
      notional: 10_000,
      maxSingleTradePct: 50,
    })).account;
    expect(seeded.positions.CSI300).toBeDefined();

    const imported = applyMultiLegTargetDraft({
      virtualCapital: 100_000,
      feeBps: 0,
      legs: [
        {
          symbol: 'GOLD_ETF',
          name: '黄金 ETF',
          targetPercent: 50,
          mark: {
            symbol: 'GOLD_ETF',
            name: '黄金 ETF',
            price: 5,
            date: '2026-07-23',
            provider: 'eastmoney',
          },
        },
        {
          symbol: 'SSE50',
          name: '上证50 ETF',
          targetPercent: 50,
          mark: {
            symbol: 'SSE50',
            name: '上证50 ETF',
            price: 2,
            date: '2026-07-23',
            provider: 'eastmoney',
          },
        },
      ],
      emergencyPaused: false,
      sourceLabel: '轮动导入 · test',
    });

    expect(imported.ok).toBe(true);
    expect(imported.account.positions.CSI300).toBeUndefined();
    expect(imported.account.positions.GOLD_ETF.quantity).toBe(10_000);
    expect(imported.account.positions.SSE50.quantity).toBe(25_000);
  });
});

