import type { MarketSymbol } from '@shared/market-research.interface';

import type { PaperMark, PaperSnapshot } from './types';

export interface PaperBookRisk {
  positionCount: number;
  cashPercent: number;
  openRiskPercent: number;
  topWeightPercent: number;
  topSymbol: string | null;
  herfindahl: number;
  diversificationScore: number;
  dayPnlPct: number;
  unrealizedPnlPct: number;
  warnings: string[];
  summary: string;
}

export interface AllocationLeg {
  symbol: MarketSymbol;
  name: string;
  targetPercent: number;
  mark: PaperMark;
}

export type AllocationTemplateId =
  | 'keep_cash_heavy'
  | 'balanced_503020'
  | 'equal_risk_sleeves'
  | 'risk_off_defensive';

export function analyzePaperBookRisk(snapshot: PaperSnapshot): PaperBookRisk {
  const weights = snapshot.positions.map((position) => position.weightPercent / 100);
  const herfindahl = weights.reduce((sum, weight) => sum + weight * weight, 0);
  const top = snapshot.positions[0] ?? null;
  const topWeightPercent = top?.weightPercent ?? 0;
  const diversificationScore = Math.max(0, Math.min(100, (1 - herfindahl) * 100));
  const unrealizedPnlPct = snapshot.equity === 0
    ? 0
    : (snapshot.unrealizedPnl / snapshot.equity) * 100;

  const warnings: string[] = [];
  if (snapshot.openRiskPercent >= 95) warnings.push('几乎满仓，缓冲现金不足');
  if (topWeightPercent >= 45) warnings.push(`单一持仓过于集中：${top?.symbol} ${topWeightPercent.toFixed(1)}%`);
  if (snapshot.dayPnlPct <= -3) warnings.push(`日内回撤已达 ${snapshot.dayPnlPct.toFixed(2)}%`);
  if (snapshot.positions.length === 1 && snapshot.openRiskPercent >= 60) warnings.push('仅单标的风险敞口，缺乏分散');
  if (snapshot.cashPercent < 5 && snapshot.positions.length > 0) warnings.push('现金比例过低，不利于再平衡与风控');

  const summary = [
    `${snapshot.positions.length} 只持仓`,
    `敞口 ${snapshot.openRiskPercent.toFixed(1)}%`,
    `头部 ${topWeightPercent.toFixed(1)}%`,
    `分散度 ${diversificationScore.toFixed(0)}`,
  ].join(' · ');

  return {
    positionCount: snapshot.positions.length,
    cashPercent: snapshot.cashPercent,
    openRiskPercent: snapshot.openRiskPercent,
    topWeightPercent,
    topSymbol: top?.symbol ?? null,
    herfindahl: Number(herfindahl.toFixed(4)),
    diversificationScore: Number(diversificationScore.toFixed(1)),
    dayPnlPct: snapshot.dayPnlPct,
    unrealizedPnlPct: Number(unrealizedPnlPct.toFixed(2)),
    warnings,
    summary,
  };
}

export function buildAllocationTemplate(
  template: AllocationTemplateId,
  marks: Map<MarketSymbol, PaperMark>,
  current?: PaperSnapshot | null,
): { id: AllocationTemplateId; title: string; detail: string; legs: AllocationLeg[]; cashPercent: number } | null {
  const require = (symbol: MarketSymbol, name: string, targetPercent: number): AllocationLeg | null => {
    const mark = marks.get(symbol);
    if (!mark || mark.price <= 0) return null;
    return { symbol, name, targetPercent, mark };
  };

  if (template === 'balanced_503020') {
    const legs = [
      require('CSI300', '沪深300 ETF', 50),
      require('GOLD_ETF', '黄金 ETF', 30),
    ].filter((item): item is AllocationLeg => Boolean(item));
    if (legs.length < 2) return null;
    return {
      id: template,
      title: '50 / 30 / 20 平衡',
      detail: '沪深300 50% · 黄金 30% · 现金 20%',
      legs,
      cashPercent: 20,
    };
  }

  if (template === 'risk_off_defensive') {
    const legs = [
      require('GOLD_ETF', '黄金 ETF', 40),
      require('SSE50', '上证50 ETF', 20),
    ].filter((item): item is AllocationLeg => Boolean(item));
    if (!legs.length) return null;
    return {
      id: template,
      title: '防守配置',
      detail: '黄金 40% · 上证50 20% · 现金 40%',
      legs,
      cashPercent: 40,
    };
  }

  if (template === 'equal_risk_sleeves') {
    const symbols = current?.positions.map((position) => position.symbol)
      ?? (['CSI300', 'GOLD_ETF', 'CSI500'] as MarketSymbol[]);
    const available = symbols
      .map((symbol) => {
        const mark = marks.get(symbol);
        if (!mark) return null;
        return {
          symbol,
          name: mark.name,
          targetPercent: 0,
          mark,
        } satisfies AllocationLeg;
      })
      .filter((item): item is AllocationLeg => Boolean(item));
    if (available.length < 2) return null;
    const each = Number((80 / available.length).toFixed(2));
    return {
      id: template,
      title: '现有持仓等权',
      detail: `在现有 ${available.length} 只上按约等权配置，保留 20% 现金`,
      legs: available.map((leg) => ({ ...leg, targetPercent: each })),
      cashPercent: 20,
    };
  }

  const core = require('CSI300', '沪深300 ETF', 30);
  if (!core) return null;
  return {
    id: template,
    title: '高现金观察',
    detail: '沪深300 30% · 现金 70%',
    legs: [core],
    cashPercent: 70,
  };
}
