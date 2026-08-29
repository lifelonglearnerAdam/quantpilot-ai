import type { PaperAccount, PaperOrder } from './types';

export interface PaperTcaReport {
  fillCount: number;
  rejectCount: number;
  buyNotional: number;
  sellNotional: number;
  totalFees: number;
  feeDragPercent: number;
  averageFillNotional: number;
  turnoverPercent: number;
  winRatePercent: number | null;
  summary: string;
}

export function analyzePaperTca(account: PaperAccount): PaperTcaReport {
  const fills = account.orders.filter((order) => order.status === 'filled');
  const rejects = account.orders.filter((order) => order.status === 'rejected');
  const buyNotional = fills.filter((order) => order.side === 'buy').reduce((sum, order) => sum + order.notional, 0);
  const sellNotional = fills.filter((order) => order.side === 'sell').reduce((sum, order) => sum + order.notional, 0);
  const totalFees = fills.reduce((sum, order) => sum + order.fee, 0);
  const traded = buyNotional + sellNotional;
  const averageFillNotional = fills.length ? traded / fills.length : 0;
  const feeDragPercent = account.initialCapital > 0 ? (totalFees / account.initialCapital) * 100 : 0;
  const turnoverPercent = account.initialCapital > 0 ? (traded / account.initialCapital) * 100 : 0;

  // Approximate round-trip quality: match sells against average buy price of same symbol.
  const buyAvg = new Map<string, { qty: number; cost: number }>();
  fills.filter((order) => order.side === 'buy').forEach((order) => {
    const current = buyAvg.get(order.symbol) ?? { qty: 0, cost: 0 };
    current.qty += order.filledShares;
    current.cost += order.fillPrice * order.filledShares;
    buyAvg.set(order.symbol, current);
  });
  const sells = fills.filter((order) => order.side === 'sell');
  let wins = 0;
  sells.forEach((order) => {
    const avg = buyAvg.get(order.symbol);
    if (!avg || avg.qty <= 0) return;
    const avgPrice = avg.cost / avg.qty;
    if (order.fillPrice > avgPrice) wins += 1;
  });
  const winRatePercent = sells.length ? (wins / sells.length) * 100 : null;

  return {
    fillCount: fills.length,
    rejectCount: rejects.length,
    buyNotional: Number(buyNotional.toFixed(2)),
    sellNotional: Number(sellNotional.toFixed(2)),
    totalFees: Number(totalFees.toFixed(2)),
    feeDragPercent: Number(feeDragPercent.toFixed(3)),
    averageFillNotional: Number(averageFillNotional.toFixed(2)),
    turnoverPercent: Number(turnoverPercent.toFixed(2)),
    winRatePercent: winRatePercent === null ? null : Number(winRatePercent.toFixed(1)),
    summary: `成交 ${fills.length} / 拒绝 ${rejects.length} · 费用 ¥${totalFees.toFixed(2)}（${feeDragPercent.toFixed(2)}%）· 换手 ${turnoverPercent.toFixed(1)}%`,
  };
}

export function latestFills(account: PaperAccount, limit = 12): PaperOrder[] {
  return account.orders.filter((order) => order.status === 'filled').slice(0, limit);
}
