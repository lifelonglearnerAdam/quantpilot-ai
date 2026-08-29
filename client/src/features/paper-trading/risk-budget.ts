import type { PaperSnapshot } from './types';

export interface RiskBudgetRule {
  id: string;
  label: string;
  limitPercent: number;
  actualPercent: number;
  breached: boolean;
  detail: string;
}

export interface RiskBudgetReport {
  rules: RiskBudgetRule[];
  breachCount: number;
  suggestedCashPercent: number;
  summary: string;
}

/**
 * Hard risk budgets for the virtual book.
 * These are policy checks, not optimization targets.
 */
export function analyzeRiskBudget(
  snapshot: PaperSnapshot,
  options?: {
    maxSingleNamePercent?: number;
    maxGrossExposurePercent?: number;
    minCashPercent?: number;
    maxDayLossPercent?: number;
  },
): RiskBudgetReport {
  const maxSingleNamePercent = options?.maxSingleNamePercent ?? 40;
  const maxGrossExposurePercent = options?.maxGrossExposurePercent ?? 90;
  const minCashPercent = options?.minCashPercent ?? 5;
  const maxDayLossPercent = options?.maxDayLossPercent ?? 3;
  const top = snapshot.positions[0] ?? null;

  const rules: RiskBudgetRule[] = [
    {
      id: 'single_name',
      label: '单一持仓上限',
      limitPercent: maxSingleNamePercent,
      actualPercent: top?.weightPercent ?? 0,
      breached: (top?.weightPercent ?? 0) > maxSingleNamePercent,
      detail: top
        ? `${top.symbol} 权重 ${top.weightPercent.toFixed(1)}% / 上限 ${maxSingleNamePercent}%`
        : '当前无持仓',
    },
    {
      id: 'gross_exposure',
      label: '总敞口上限',
      limitPercent: maxGrossExposurePercent,
      actualPercent: snapshot.openRiskPercent,
      breached: snapshot.openRiskPercent > maxGrossExposurePercent,
      detail: `风险资产 ${snapshot.openRiskPercent.toFixed(1)}% / 上限 ${maxGrossExposurePercent}%`,
    },
    {
      id: 'min_cash',
      label: '最低现金',
      limitPercent: minCashPercent,
      actualPercent: snapshot.cashPercent,
      breached: snapshot.cashPercent < minCashPercent && snapshot.positions.length > 0,
      detail: `现金 ${snapshot.cashPercent.toFixed(1)}% / 下限 ${minCashPercent}%`,
    },
    {
      id: 'day_loss',
      label: '单日亏损线',
      limitPercent: maxDayLossPercent,
      actualPercent: Math.abs(Math.min(0, snapshot.dayPnlPct)),
      breached: snapshot.dayPnlPct <= -maxDayLossPercent,
      detail: `日内 ${snapshot.dayPnlPct.toFixed(2)}% / 线 -${maxDayLossPercent}%`,
    },
  ];

  const breachCount = rules.filter((rule) => rule.breached).length;
  const suggestedCashPercent = Math.max(
    minCashPercent,
    snapshot.openRiskPercent > maxGrossExposurePercent
      ? 100 - maxGrossExposurePercent
      : snapshot.cashPercent,
  );

  return {
    rules,
    breachCount,
    suggestedCashPercent: Number(suggestedCashPercent.toFixed(1)),
    summary: breachCount
      ? `${breachCount} 条风险预算已触发`
      : '风险预算全部通过',
  };
}
