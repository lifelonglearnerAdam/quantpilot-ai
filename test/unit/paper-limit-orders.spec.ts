import {
  placePaperOrder,
  processWorkingOrders,
  resetPaperAccount,
} from '../../client/src/features/paper-trading/engine';
import type { PaperMark } from '../../client/src/features/paper-trading/types';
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

describe('paper limit and next-bar orders', () => {
  it('parks next-bar orders as working and fills later', () => {
    const account = resetPaperAccount(100_000, 10);
    const parked = placePaperOrder(account, {
      symbol: 'CSI300',
      name: '沪深300',
      side: 'buy',
      qtyMode: 'notional',
      notional: 10_000,
      fillMode: 'next_open_proxy',
      mark: mark('CSI300', 4),
      maxSingleTradePct: 20,
      maxDailyLossPct: 5,
      emergencyPaused: false,
    });
    expect(parked.ok).toBe(true);
    expect(parked.order.status).toBe('working');
    expect(parked.account.cash).toBe(100_000);

    const marks = new Map([['CSI300' as MarketSymbol, mark('CSI300', 4.1)]]);
    const processed = processWorkingOrders(parked.account, marks, {
      maxSingleTradePct: 20,
      maxDailyLossPct: 5,
      emergencyPaused: false,
    });
    expect(processed.filled).toBe(1);
    expect(processed.account.positions.CSI300).toBeDefined();
    expect(processed.account.orders[0].status).toBe('filled');
  });

  it('fills limit buy only when mark crosses below limit', () => {
    const account = resetPaperAccount(100_000, 0);
    const parked = placePaperOrder(account, {
      symbol: 'GOLD_ETF',
      name: '黄金',
      side: 'buy',
      qtyMode: 'shares',
      shares: 100,
      fillMode: 'limit',
      limitPrice: 5,
      mark: mark('GOLD_ETF', 5.2),
      maxSingleTradePct: 50,
      maxDailyLossPct: 5,
      emergencyPaused: false,
    });
    expect(parked.order.status).toBe('working');

    const stillWorking = processWorkingOrders(
      parked.account,
      new Map([['GOLD_ETF' as MarketSymbol, mark('GOLD_ETF', 5.1)]]),
      { maxSingleTradePct: 50, maxDailyLossPct: 5, emergencyPaused: false },
    );
    expect(stillWorking.filled).toBe(0);
    expect(stillWorking.account.orders.some((order) => order.status === 'working')).toBe(true);

    const filled = processWorkingOrders(
      stillWorking.account,
      new Map([['GOLD_ETF' as MarketSymbol, mark('GOLD_ETF', 4.9)]]),
      { maxSingleTradePct: 50, maxDailyLossPct: 5, emergencyPaused: false },
    );
    expect(filled.filled).toBe(1);
    expect(filled.account.positions.GOLD_ETF.quantity).toBe(100);
  });
});
