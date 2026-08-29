import type { MarketOverview, MarketSymbol } from '@shared/market-research.interface';

import {
  createDefaultPaperAccount,
  type MarkedPosition,
  type PaperAccount,
  type PaperMark,
  type PaperOrder,
  type PaperSnapshot,
  type PlaceOrderInput,
  type PlaceOrderResult,
} from './types';

const MAX_ORDERS = 80;

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

function roundShares(value: number) {
  return Math.floor(value * 1000) / 1000;
}

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

export function hydratePaperAccount(payload: Partial<PaperAccount> | undefined, fallbackCapital: number): PaperAccount {
  const base = createDefaultPaperAccount(fallbackCapital);
  if (!payload) return base;
  return {
    ...base,
    ...payload,
    virtualOnly: true,
    baseCurrency: 'CNY',
    cash: Number.isFinite(payload.cash) ? Number(payload.cash) : base.cash,
    initialCapital: Number.isFinite(payload.initialCapital) ? Number(payload.initialCapital) : fallbackCapital,
    feeBps: Number.isFinite(payload.feeBps) ? Number(payload.feeBps) : base.feeBps,
    positions: payload.positions ?? {},
    orders: Array.isArray(payload.orders)
      ? payload.orders.slice(0, MAX_ORDERS).map((order) => ({
          ...order,
          fillMode: order.fillMode ?? 'last_close',
          limitPrice: order.limitPrice ?? null,
        }))
      : [],
    realizedPnl: Number.isFinite(payload.realizedPnl) ? Number(payload.realizedPnl) : 0,
    dayStartEquity: Number.isFinite(payload.dayStartEquity) ? Number(payload.dayStartEquity) : base.dayStartEquity,
    dayStartDate: payload.dayStartDate ?? base.dayStartDate,
    updatedAt: payload.updatedAt ?? base.updatedAt,
  };
}

export function buildMarkMap(overview: MarketOverview | null): Map<MarketSymbol, PaperMark> {
  const map = new Map<MarketSymbol, PaperMark>();
  overview?.snapshots.forEach((snapshot) => {
    if (snapshot.status !== 'available' || snapshot.close === null || snapshot.close <= 0) return;
    map.set(snapshot.symbol, {
      symbol: snapshot.symbol,
      name: snapshot.name,
      price: snapshot.close,
      date: snapshot.date,
      provider: snapshot.provider,
    });
  });
  return map;
}

export function markAccount(account: PaperAccount, marks: Map<MarketSymbol, PaperMark>): PaperSnapshot {
  const today = todayKey();
  let marketValue = 0;
  let unrealizedPnl = 0;
  const positions: MarkedPosition[] = Object.values(account.positions)
    .filter((lot) => lot.quantity > 0)
    .map((lot) => {
      const mark = marks.get(lot.symbol);
      const marketPrice = mark?.price ?? lot.avgPrice;
      const value = marketPrice * lot.quantity;
      const cost = lot.avgPrice * lot.quantity;
      const pnl = value - cost;
      marketValue += value;
      unrealizedPnl += pnl;
      return {
        ...lot,
        marketPrice,
        marketValue: roundMoney(value),
        costBasis: roundMoney(cost),
        unrealizedPnl: roundMoney(pnl),
        unrealizedPnlPct: cost === 0 ? 0 : roundMoney((pnl / cost) * 100),
        weightPercent: 0,
        markDate: mark?.date ?? null,
        provider: mark?.provider ?? null,
      };
    })
    .sort((a, b) => b.marketValue - a.marketValue);

  const equity = roundMoney(account.cash + marketValue);
  const dayStartEquity = account.dayStartDate === today ? account.dayStartEquity : equity;
  const dayPnl = roundMoney(equity - dayStartEquity);
  const dayPnlPct = dayStartEquity === 0 ? 0 : roundMoney((dayPnl / dayStartEquity) * 100);

  positions.forEach((position) => {
    position.weightPercent = equity === 0 ? 0 : roundMoney((position.marketValue / equity) * 100);
  });

  return {
    account: {
      ...account,
      dayStartDate: today,
      dayStartEquity,
    },
    positions,
    equity,
    marketValue: roundMoney(marketValue),
    unrealizedPnl: roundMoney(unrealizedPnl),
    dayPnl,
    dayPnlPct,
    openRiskPercent: equity === 0 ? 0 : roundMoney((marketValue / equity) * 100),
    cashPercent: equity === 0 ? 0 : roundMoney((account.cash / equity) * 100),
  };
}

function reject(
  account: PaperAccount,
  draft: {
    symbol: PaperOrder['symbol'];
    name: string;
    side: PaperOrder['side'];
    qtyMode: PaperOrder['qtyMode'];
    fillMode?: PaperOrder['fillMode'];
    requestedShares: number | null;
    requestedNotional: number | null;
    requestedPercent: number | null;
    limitPrice?: number | null;
    fillPrice: number;
    markSource: string;
    rejectReason: string;
  },
): PlaceOrderResult {
  const order: PaperOrder = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    status: 'rejected',
    rejectReason: draft.rejectReason,
    virtualOnly: true,
    symbol: draft.symbol,
    name: draft.name,
    side: draft.side,
    qtyMode: draft.qtyMode,
    fillMode: draft.fillMode ?? 'last_close',
    requestedShares: draft.requestedShares,
    requestedNotional: draft.requestedNotional,
    requestedPercent: draft.requestedPercent,
    limitPrice: draft.limitPrice ?? null,
    filledShares: 0,
    fillPrice: draft.fillPrice,
    notional: 0,
    fee: 0,
    markSource: draft.markSource,
  };
  return {
    ok: false,
    account: {
      ...account,
      orders: [order, ...account.orders].slice(0, MAX_ORDERS),
      updatedAt: new Date().toISOString(),
    },
    order,
    message: draft.rejectReason,
  };
}

export function placePaperOrder(account: PaperAccount, input: PlaceOrderInput): PlaceOrderResult {
  const marks = new Map([[input.mark.symbol, input.mark]]);
  const snapshot = markAccount(account, marks);
  const working = snapshot.account;
  const fillMode = input.fillMode ?? 'last_close';
  const fillPrice = input.mark.price;
  const markSource = fillMode === 'next_open_proxy'
    ? `${input.mark.provider ?? 'public'} · ${input.mark.date ?? '无日期'} · 下一根K线代理（待成交）`
    : fillMode === 'limit'
      ? `${input.mark.provider ?? 'public'} · ${input.mark.date ?? '无日期'} · 限价挂单（待触发）`
      : `${input.mark.provider ?? 'public'} · ${input.mark.date ?? '无日期'} · 日线收盘`;

  const baseOrder = {
    symbol: input.symbol,
    name: input.name,
    side: input.side,
    qtyMode: input.qtyMode,
    fillMode,
    requestedShares: input.shares ?? null,
    requestedNotional: input.notional ?? null,
    requestedPercent: input.percent ?? null,
    limitPrice: input.limitPrice ?? null,
    fillPrice,
    markSource,
  };

  if (input.emergencyPaused) {
    return reject(working, { ...baseOrder, rejectReason: '紧急暂停已开启：虚拟下单已冻结' });
  }
  if (!Number.isFinite(fillPrice) || fillPrice <= 0) {
    return reject(working, { ...baseOrder, rejectReason: '没有可用公开日线价格，无法成交' });
  }
  if (snapshot.dayPnlPct <= -Math.abs(input.maxDailyLossPct)) {
    return reject(working, {
      ...baseOrder,
      rejectReason: `已触发单日亏损线 ${input.maxDailyLossPct}%（当前 ${snapshot.dayPnlPct.toFixed(2)}%）`,
    });
  }

  let shares = 0;
  if (input.qtyMode === 'shares') {
    shares = roundShares(Number(input.shares ?? 0));
  } else if (input.qtyMode === 'notional') {
    shares = roundShares(Number(input.notional ?? 0) / fillPrice);
  } else {
    const pct = Number(input.percent ?? 0);
    shares = roundShares((snapshot.equity * (pct / 100)) / fillPrice);
  }

  if (!Number.isFinite(shares) || shares <= 0) {
    return reject(working, { ...baseOrder, rejectReason: '下单数量无效' });
  }

  const gross = shares * fillPrice;
  const fee = roundMoney(gross * (working.feeBps / 10_000));
  const maxNotional = snapshot.equity * (Math.max(input.maxSingleTradePct, 0) / 100);
  if (gross > maxNotional + 1e-6) {
    return reject(working, {
      ...baseOrder,
      rejectReason: `超过单次上限 ${input.maxSingleTradePct}%（本笔约 ${((gross / snapshot.equity) * 100).toFixed(1)}%）`,
    });
  }

  // Next-bar / limit mode: reserve/validate constraints now, fill later via processWorkingOrders.
  if (fillMode === 'next_open_proxy' || fillMode === 'limit') {
    if (fillMode === 'limit') {
      const limitPrice = Number(input.limitPrice);
      if (!Number.isFinite(limitPrice) || limitPrice <= 0) {
        return reject(working, { ...baseOrder, rejectReason: '限价必须为正数' });
      }
    }
    if (input.side === 'buy' && gross + fee > working.cash + 1e-6) {
      return reject(working, { ...baseOrder, rejectReason: `现金不足：需要 ¥${(gross + fee).toFixed(2)}，可用 ¥${working.cash.toFixed(2)}` });
    }
    if (input.side === 'sell') {
      const existing = working.positions[input.symbol];
      if (!existing || existing.quantity < shares - 1e-9) {
        return reject(working, { ...baseOrder, rejectReason: '没有足够可卖持仓（挂单）' });
      }
    }
    const order: PaperOrder = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ...baseOrder,
      limitPrice: fillMode === 'limit' ? Number(input.limitPrice) : null,
      filledShares: 0,
      notional: 0,
      fee: 0,
      status: 'working',
      virtualOnly: true,
      scheduledFor: fillMode === 'limit'
        ? `限价 ${Number(input.limitPrice).toFixed(3)} 待触发`
        : (input.nextSessionLabel ?? '下一交易日开盘代理'),
    };
    return {
      ok: true,
      account: {
        ...working,
        orders: [order, ...working.orders].slice(0, MAX_ORDERS),
        updatedAt: new Date().toISOString(),
      },
      order,
      message: fillMode === 'limit'
        ? `已挂虚拟限价单：${input.side === 'buy' ? '买入' : '卖出'} ${shares} 股 @ ${Number(input.limitPrice).toFixed(3)}`
        : `已挂虚拟下一根K线订单：${input.side === 'buy' ? '买入' : '卖出'} ${shares} 股（待成交）`,
    };
  }

  const positions = { ...working.positions };

  if (input.side === 'buy') {
    const cashNeed = gross + fee;
    if (cashNeed > working.cash + 1e-6) {
      return reject(working, { ...baseOrder, rejectReason: `现金不足：需要 ¥${cashNeed.toFixed(2)}，可用 ¥${working.cash.toFixed(2)}` });
    }
    const existing = positions[input.symbol];
    if (existing) {
      const totalQty = existing.quantity + shares;
      const avgPrice = (existing.avgPrice * existing.quantity + fillPrice * shares) / totalQty;
      positions[input.symbol] = {
        symbol: input.symbol,
        name: input.name,
        quantity: roundShares(totalQty),
        avgPrice: roundMoney(avgPrice),
      };
    } else {
      positions[input.symbol] = {
        symbol: input.symbol,
        name: input.name,
        quantity: shares,
        avgPrice: roundMoney(fillPrice),
      };
    }
    const order: PaperOrder = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ...baseOrder,
      limitPrice: null,
      filledShares: shares,
      notional: roundMoney(gross),
      fee,
      status: 'filled',
      virtualOnly: true,
    };
    return {
      ok: true,
      account: {
        ...working,
        cash: roundMoney(working.cash - cashNeed),
        positions,
        orders: [order, ...working.orders].slice(0, MAX_ORDERS),
        updatedAt: new Date().toISOString(),
      },
      order,
      message: `虚拟买入成交 ${shares} 股 @ ${fillPrice.toFixed(3)}`,
    };
  }

  const existing = positions[input.symbol];
  if (!existing || existing.quantity <= 0) {
    return reject(working, { ...baseOrder, rejectReason: '没有可卖持仓' });
  }
  if (shares > existing.quantity + 1e-9) {
    return reject(working, { ...baseOrder, rejectReason: `可卖数量不足：持仓 ${existing.quantity}` });
  }

  const proceeds = gross - fee;
  const realized = (fillPrice - existing.avgPrice) * shares - fee;
  const remain = roundShares(existing.quantity - shares);
  if (remain <= 0) delete positions[input.symbol];
  else {
    positions[input.symbol] = {
      ...existing,
      quantity: remain,
    };
  }

  const order: PaperOrder = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    ...baseOrder,
    limitPrice: null,
    filledShares: shares,
    notional: roundMoney(gross),
    fee,
    status: 'filled',
    virtualOnly: true,
  };

  return {
    ok: true,
    account: {
      ...working,
      cash: roundMoney(working.cash + proceeds),
      positions,
      realizedPnl: roundMoney(working.realizedPnl + realized),
      orders: [order, ...working.orders].slice(0, MAX_ORDERS),
      updatedAt: new Date().toISOString(),
    },
    order,
    message: `虚拟卖出成交 ${shares} 股 @ ${fillPrice.toFixed(3)}`,
  };
}

/**
 * Fill working next-bar orders using the latest available mark as open proxy.
 * This is intentionally a research approximation, not exchange matching.
 */
export function cancelWorkingOrder(account: PaperAccount, orderId: string): PaperAccount {
  const target = account.orders.find((order) => order.id === orderId);
  if (!target || target.status !== 'working') return account;
  const cancelled: PaperOrder = {
    ...target,
    status: 'rejected',
    rejectReason: '用户取消挂单',
    markSource: `${target.markSource} · 已取消`,
  };
  return {
    ...account,
    orders: [cancelled, ...account.orders.filter((order) => order.id !== orderId)].slice(0, MAX_ORDERS),
    updatedAt: new Date().toISOString(),
  };
}

export function cancelAllWorkingOrders(account: PaperAccount): { account: PaperAccount; cancelled: number } {
  const working = account.orders.filter((order) => order.status === 'working');
  if (!working.length) return { account, cancelled: 0 };
  let next = account;
  working.forEach((order) => {
    next = cancelWorkingOrder(next, order.id);
  });
  return { account: next, cancelled: working.length };
}

/**
 * Optional participation-aware slippage model for research fills.
 * Not exchange microstructure; a transparent linear impact proxy.
 */
export function applyResearchSlippage(input: {
  price: number;
  side: 'buy' | 'sell';
  notional: number;
  averageDailyAmount?: number | null;
  baseSlippageBps?: number;
}): number {
  const base = Math.max(0, input.baseSlippageBps ?? 5) / 10_000;
  const adv = input.averageDailyAmount && input.averageDailyAmount > 0 ? input.averageDailyAmount : null;
  const participation = adv ? input.notional / adv : 0;
  const impact = Math.min(0.01, participation * 0.25); // cap 100 bps
  const total = base + impact;
  return input.side === 'buy' ? input.price * (1 + total) : input.price * (1 - total);
}

export function processWorkingOrders(
  account: PaperAccount,
  marks: Map<MarketSymbol, PaperMark>,
  limits: { maxSingleTradePct: number; maxDailyLossPct: number; emergencyPaused: boolean; averageDailyAmountBySymbol?: Map<MarketSymbol, number> },
): { account: PaperAccount; filled: number; rejected: number; messages: string[] } {
  let current = account;
  let filled = 0;
  let rejected = 0;
  const messages: string[] = [];
  const workingOrders = account.orders.filter((order) => order.status === 'working');
  // Keep non-working orders first; re-append results.
  const rest = account.orders.filter((order) => order.status !== 'working');
  current = { ...current, orders: rest };

  for (const order of workingOrders) {
    const mark = marks.get(order.symbol);
    if (!mark) {
      // keep waiting if mark temporarily unavailable for limit/next-bar
      current = {
        ...current,
        orders: [order, ...current.orders].slice(0, MAX_ORDERS),
      };
      continue;
    }

    if (order.fillMode === 'limit') {
      const limitPrice = order.limitPrice ?? 0;
      const hit = order.side === 'buy'
        ? mark.price <= limitPrice
        : mark.price >= limitPrice;
      if (!hit) {
        // still working
        current = {
          ...current,
          orders: [order, ...current.orders].slice(0, MAX_ORDERS),
        };
        continue;
      }
    }

    const rawPrice = order.fillMode === 'limit' && order.limitPrice ? order.limitPrice : mark.price;
    const sharesHint = order.requestedShares
      ?? (order.requestedNotional ? order.requestedNotional / Math.max(rawPrice, 1e-9) : 0);
    const notionalHint = Math.abs(sharesHint * rawPrice);
    const slipped = applyResearchSlippage({
      price: rawPrice,
      side: order.side,
      notional: notionalHint,
      averageDailyAmount: limits.averageDailyAmountBySymbol?.get(order.symbol) ?? null,
      baseSlippageBps: 5,
    });
    const result = placePaperOrder(current, {
      symbol: order.symbol,
      name: order.name,
      side: order.side,
      qtyMode: order.qtyMode,
      fillMode: 'last_close',
      shares: order.requestedShares ?? undefined,
      notional: order.requestedNotional ?? undefined,
      percent: order.requestedPercent ?? undefined,
      mark: {
        ...mark,
        // open/limit proxy with optional research slippage
        price: slipped,
      },
      maxSingleTradePct: limits.maxSingleTradePct,
      maxDailyLossPct: limits.maxDailyLossPct,
      emergencyPaused: limits.emergencyPaused,
    });
    current = result.account;
    if (result.ok && result.order.status === 'filled') {
      filled += 1;
      const latest = current.orders[0];
      if (latest && latest.id === result.order.id) {
        current = {
          ...current,
          orders: [
            {
              ...latest,
              fillMode: order.fillMode,
              limitPrice: order.limitPrice,
              markSource: order.fillMode === 'limit'
                ? `${mark.provider ?? 'public'} · ${mark.date ?? '无日期'} · 限价触发成交 @ ${(order.limitPrice ?? mark.price).toFixed(3)}`
                : `${mark.provider ?? 'public'} · ${mark.date ?? '无日期'} · 下一根K线开盘代理成交`,
            },
            ...current.orders.slice(1),
          ],
        };
      }
      messages.push(result.message);
    } else {
      rejected += 1;
      messages.push(result.message);
    }
  }

  return { account: current, filled, rejected, messages };
}

export function resetPaperAccount(virtualCapital: number, feeBps = 10): PaperAccount {
  return createDefaultPaperAccount(virtualCapital, feeBps);
}

/**
 * Build a virtual book that mirrors the latest backtest sleeve weight.
 * Always starts from a clean cash account (replace semantics) so research path
 * and paper path never silently merge. Caller must confirm before persisting.
 */
export function applyMultiLegTargetDraft(input: {
  virtualCapital: number;
  feeBps?: number;
  legs: Array<{
    symbol: MarketSymbol;
    name: string;
    targetPercent: number;
    mark: PaperMark;
  }>;
  emergencyPaused: boolean;
  sourceLabel: string;
}): PlaceOrderResult {
  const feeBps = input.feeBps ?? 10;
  let account = resetPaperAccount(input.virtualCapital, feeBps);
  if (input.emergencyPaused) {
    return reject(account, {
      symbol: input.legs[0]?.symbol ?? ('CSI300' as MarketSymbol),
      name: input.legs[0]?.name ?? '—',
      side: 'buy',
      qtyMode: 'percent',
      requestedShares: null,
      requestedNotional: null,
      requestedPercent: null,
      fillPrice: input.legs[0]?.mark.price ?? 0,
      markSource: input.sourceLabel,
      rejectReason: '紧急暂停已开启：不能导入组合仓位',
    });
  }
  const validLegs = input.legs.filter((leg) => leg.targetPercent > 0 && leg.mark.price > 0);
  if (!validLegs.length) {
    return reject(account, {
      symbol: 'CSI300' as MarketSymbol,
      name: '组合',
      side: 'buy',
      qtyMode: 'percent',
      requestedShares: null,
      requestedNotional: null,
      requestedPercent: null,
      fillPrice: 0,
      markSource: input.sourceLabel,
      rejectReason: '没有可导入的有效持仓腿',
    });
  }

  const totalTarget = validLegs.reduce((sum, leg) => sum + leg.targetPercent, 0);
  const scale = totalTarget > 100 ? 100 / totalTarget : 1;
  const filledOrders: PaperOrder[] = [];

  for (const leg of validLegs) {
    const target = leg.targetPercent * scale;
    const step = placePaperOrder(account, {
      symbol: leg.symbol,
      name: leg.name,
      side: 'buy',
      qtyMode: 'percent',
      percent: target,
      mark: leg.mark,
      maxSingleTradePct: 100,
      maxDailyLossPct: 100,
      emergencyPaused: false,
    });
    account = step.account;
    if (!step.ok) {
      return {
        ok: false,
        account,
        order: step.order,
        message: `${leg.symbol} 导入失败：${step.message}`,
      };
    }
    filledOrders.push({
      ...step.order,
      markSource: `${input.sourceLabel} · 目标 ${target.toFixed(1)}%`,
    });
  }

  const last = filledOrders.at(-1)!;
  return {
    ok: true,
    account: {
      ...account,
      orders: [...filledOrders.reverse(), ...account.orders.filter((item) => !filledOrders.some((fill) => fill.id === item.id))].slice(0, MAX_ORDERS),
      updatedAt: new Date().toISOString(),
    },
    order: last,
    message: `已导入 ${validLegs.length} 条虚拟持仓腿（覆盖账户，公开日线成交）`,
  };
}

export function applyBacktestTargetDraft(input: {
  virtualCapital: number;
  feeBps?: number;
  symbol: MarketSymbol;
  name: string;
  targetPercent: number;
  mark: PaperMark;
  emergencyPaused: boolean;
  sourceLabel: string;
}): PlaceOrderResult {
  const feeBps = input.feeBps ?? 10;
  const clean = resetPaperAccount(input.virtualCapital, feeBps);
  if (input.emergencyPaused) {
    return reject(clean, {
      symbol: input.symbol,
      name: input.name,
      side: 'buy',
      qtyMode: 'percent',
      requestedShares: null,
      requestedNotional: null,
      requestedPercent: input.targetPercent,
      fillPrice: input.mark.price,
      markSource: input.sourceLabel,
      rejectReason: '紧急暂停已开启：不能导入回测仓位',
    });
  }
  if (!Number.isFinite(input.targetPercent) || input.targetPercent <= 0) {
    return reject(clean, {
      symbol: input.symbol,
      name: input.name,
      side: 'buy',
      qtyMode: 'percent',
      requestedShares: null,
      requestedNotional: null,
      requestedPercent: input.targetPercent,
      fillPrice: input.mark.price,
      markSource: input.sourceLabel,
      rejectReason: '回测末仓为 0 或无效，没有可导入的目标仓位',
    });
  }
  if (!Number.isFinite(input.mark.price) || input.mark.price <= 0) {
    return reject(clean, {
      symbol: input.symbol,
      name: input.name,
      side: 'buy',
      qtyMode: 'percent',
      requestedShares: null,
      requestedNotional: null,
      requestedPercent: input.targetPercent,
      fillPrice: 0,
      markSource: input.sourceLabel,
      rejectReason: '没有可用公开日线价格，无法导入',
    });
  }

  const capped = Math.min(100, Math.max(0, input.targetPercent));
  // Import intentionally bypasses maxSingleTradePct — user already confirmed full sleeve replace.
  const result = placePaperOrder(clean, {
    symbol: input.symbol,
    name: input.name,
    side: 'buy',
    qtyMode: 'percent',
    percent: capped,
    mark: input.mark,
    maxSingleTradePct: 100,
    maxDailyLossPct: 100,
    emergencyPaused: false,
  });

  if (!result.ok) return result;

  const note: PaperOrder = {
    ...result.order,
    markSource: `${input.sourceLabel} · 末仓 ${capped.toFixed(1)}%`,
  };
  return {
    ok: true,
    account: {
      ...result.account,
      orders: [note, ...result.account.orders.filter((item) => item.id !== note.id)].slice(0, MAX_ORDERS),
      updatedAt: new Date().toISOString(),
    },
    order: note,
    message: `已用回测末仓覆盖虚拟账户：${input.symbol} 目标 ${capped.toFixed(1)}%（公开日线成交）`,
  };
}

export function serializePaperAccount(account: PaperAccount): Record<string, unknown> {
  return {
    virtualOnly: true,
    baseCurrency: account.baseCurrency,
    cash: account.cash,
    initialCapital: account.initialCapital,
    feeBps: account.feeBps,
    positions: account.positions,
    orders: account.orders.slice(0, MAX_ORDERS),
    realizedPnl: account.realizedPnl,
    dayStartEquity: account.dayStartEquity,
    dayStartDate: account.dayStartDate,
    updatedAt: account.updatedAt,
  };
}
