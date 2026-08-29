import type { PaperSnapshot } from './types';

export interface PaperEquityPoint {
  at: string;
  equity: number;
  cash: number;
  marketValue: number;
  dayPnl: number;
}

const STORAGE_KEY = 'quantpilot-paper-equity-history-v1';
const MAX_POINTS = 400;

export function loadPaperEquityHistory(): PaperEquityPoint[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PaperEquityPoint[];
    return Array.isArray(parsed) ? parsed.slice(-MAX_POINTS) : [];
  } catch {
    return [];
  }
}

export function appendPaperEquitySnapshot(snapshot: PaperSnapshot): PaperEquityPoint[] {
  const current = loadPaperEquityHistory();
  const last = current.at(-1);
  const nextPoint: PaperEquityPoint = {
    at: new Date().toISOString(),
    equity: snapshot.equity,
    cash: snapshot.account.cash,
    marketValue: snapshot.marketValue,
    dayPnl: snapshot.dayPnl,
  };
  // Avoid spamming identical snapshots within a short window.
  if (
    last
    && Math.abs(last.equity - nextPoint.equity) < 0.01
    && Date.parse(nextPoint.at) - Date.parse(last.at) < 60_000
  ) {
    return current;
  }
  const next = [...current, nextPoint].slice(-MAX_POINTS);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function clearPaperEquityHistory() {
  localStorage.removeItem(STORAGE_KEY);
  return [] as PaperEquityPoint[];
}
