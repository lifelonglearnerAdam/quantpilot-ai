import type { MarketSymbol } from '@shared/market-research.interface';

export type PaperSide = 'buy' | 'sell';
export type PaperQtyMode = 'shares' | 'notional' | 'percent';
export type PaperOrderStatus = 'filled' | 'rejected' | 'working';
export type PaperFillMode = 'last_close' | 'next_open_proxy' | 'limit';

export interface PaperLot {
  symbol: MarketSymbol;
  name: string;
  quantity: number;
  avgPrice: number;
}

export interface PaperOrder {
  id: string;
  createdAt: string;
  symbol: MarketSymbol;
  name: string;
  side: PaperSide;
  qtyMode: PaperQtyMode;
  fillMode: PaperFillMode;
  requestedShares: number | null;
  requestedNotional: number | null;
  requestedPercent: number | null;
  limitPrice: number | null;
  filledShares: number;
  fillPrice: number;
  notional: number;
  fee: number;
  status: PaperOrderStatus;
  rejectReason?: string;
  virtualOnly: true;
  markSource: string;
  scheduledFor?: string;
}

export interface PaperAccount {
  virtualOnly: true;
  baseCurrency: 'CNY';
  cash: number;
  initialCapital: number;
  feeBps: number;
  positions: Record<string, PaperLot>;
  orders: PaperOrder[];
  realizedPnl: number;
  dayStartEquity: number;
  dayStartDate: string;
  updatedAt: string;
}

export interface PaperMark {
  symbol: MarketSymbol;
  name: string;
  price: number;
  date: string | null;
  provider: string | null;
}

export interface MarkedPosition extends PaperLot {
  marketPrice: number;
  marketValue: number;
  costBasis: number;
  unrealizedPnl: number;
  unrealizedPnlPct: number;
  weightPercent: number;
  markDate: string | null;
  provider: string | null;
}

export interface PaperSnapshot {
  account: PaperAccount;
  positions: MarkedPosition[];
  equity: number;
  marketValue: number;
  unrealizedPnl: number;
  dayPnl: number;
  dayPnlPct: number;
  openRiskPercent: number;
  cashPercent: number;
}

export interface PlaceOrderInput {
  symbol: MarketSymbol;
  name: string;
  side: PaperSide;
  qtyMode: PaperQtyMode;
  fillMode?: PaperFillMode;
  shares?: number;
  notional?: number;
  percent?: number;
  limitPrice?: number;
  mark: PaperMark;
  maxSingleTradePct: number;
  maxDailyLossPct: number;
  emergencyPaused: boolean;
  /** When fillMode=next_open_proxy/limit, treat as working until processWorkingOrders. */
  nextSessionLabel?: string;
}

export interface PlaceOrderResult {
  ok: boolean;
  account: PaperAccount;
  order: PaperOrder;
  message: string;
}

export function createDefaultPaperAccount(virtualCapital = 100_000, feeBps = 10): PaperAccount {
  const today = new Date().toISOString().slice(0, 10);
  return {
    virtualOnly: true,
    baseCurrency: 'CNY',
    cash: virtualCapital,
    initialCapital: virtualCapital,
    feeBps,
    positions: {},
    orders: [],
    realizedPnl: 0,
    dayStartEquity: virtualCapital,
    dayStartDate: today,
    updatedAt: new Date().toISOString(),
  };
}
