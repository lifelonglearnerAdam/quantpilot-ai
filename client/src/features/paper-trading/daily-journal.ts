import type { PaperAccount } from './types';
import type { PaperSnapshot } from './types';
import type { RiskBudgetReport } from './risk-budget';
import type { PaperTcaReport } from './tca';

export interface PaperDailyJournalEntry {
  date: string;
  equity: number;
  cash: number;
  marketValue: number;
  dayPnl: number;
  dayPnlPct: number;
  fillCount: number;
  rejectCount: number;
  feeTotal: number;
  breachCount: number;
  notes: string[];
}

const STORAGE_KEY = 'quantpilot-paper-daily-journal-v1';
const MAX_DAYS = 120;

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

export function loadPaperDailyJournal(): PaperDailyJournalEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PaperDailyJournalEntry[];
    return Array.isArray(parsed) ? parsed.slice(-MAX_DAYS) : [];
  } catch {
    return [];
  }
}

export function upsertPaperDailyJournal(input: {
  snapshot: PaperSnapshot;
  account: PaperAccount;
  tca: PaperTcaReport;
  budget: RiskBudgetReport;
}): PaperDailyJournalEntry[] {
  const date = todayKey();
  const current = loadPaperDailyJournal();
  const notes = [
    ...input.budget.rules.filter((rule) => rule.breached).map((rule) => rule.detail),
  ];
  const entry: PaperDailyJournalEntry = {
    date,
    equity: input.snapshot.equity,
    cash: input.snapshot.account.cash,
    marketValue: input.snapshot.marketValue,
    dayPnl: input.snapshot.dayPnl,
    dayPnlPct: input.snapshot.dayPnlPct,
    fillCount: input.tca.fillCount,
    rejectCount: input.tca.rejectCount,
    feeTotal: input.tca.totalFees,
    breachCount: input.budget.breachCount,
    notes,
  };
  const withoutToday = current.filter((item) => item.date !== date);
  const next = [...withoutToday, entry].slice(-MAX_DAYS);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}
