import type {
  StrategyComparisonReport,
  StrategyEnsembleMember,
  StrategyEnsembleReport,
} from '@shared/market-research.interface';

/**
 * Fail-closed ensemble weights from fixed strategy comparison rows.
 * Rejected verdicts get zero weight. Remaining weight is proportional to
 * max(0, OOS Sharpe) * walk-forward pass rate.
 */
export function buildStrategyEnsemble(report: StrategyComparisonReport): StrategyEnsembleReport {
  const members: StrategyEnsembleMember[] = report.rows.map((row) => {
    if (row.verdictLevel === 'reject') {
      return {
        strategyId: row.strategyId,
        strategyName: row.strategyName,
        weightPercent: 0,
        score: 0,
        vetoed: true,
        vetoReason: row.verdictTitle,
      };
    }
    if (row.outOfSampleCagrPercent <= 0 || row.walkForwardPassRatePercent < 20) {
      return {
        strategyId: row.strategyId,
        strategyName: row.strategyName,
        weightPercent: 0,
        score: 0,
        vetoed: true,
        vetoReason: row.outOfSampleCagrPercent <= 0
          ? '样本外年化未转正'
          : 'Walk-forward 通过率过低',
      };
    }
    const score = Math.max(0, row.outOfSampleSharpe) * Math.max(0.1, row.walkForwardPassRatePercent / 100);
    return {
      strategyId: row.strategyId,
      strategyName: row.strategyName,
      weightPercent: 0,
      score: Number(score.toFixed(4)),
      vetoed: false,
    };
  });

  const active = members.filter((member) => !member.vetoed && member.score > 0);
  const totalScore = active.reduce((sum, member) => sum + member.score, 0);
  if (totalScore > 0) {
    active.forEach((member) => {
      member.weightPercent = Number(((member.score / totalScore) * 100).toFixed(2));
    });
  }

  // Normalize residual rounding into the largest active sleeve.
  const weightSum = members.reduce((sum, member) => sum + member.weightPercent, 0);
  if (active.length && Math.abs(weightSum - 100) > 0.05) {
    const leader = [...active].sort((a, b) => b.weightPercent - a.weightPercent)[0];
    leader.weightPercent = Number((leader.weightPercent + (100 - weightSum)).toFixed(2));
  }

  return {
    generatedAt: new Date().toISOString(),
    symbol: report.symbol,
    members,
    activeCount: active.length,
    summary: active.length
      ? `集成 ${active.length} 个未否决策略 · ${active.map((item) => `${item.strategyName} ${item.weightPercent}%`).join(' / ')}`
      : '全部策略被否决，集成为空仓/现金',
    disclosure: '集成权重只用于研究对照，不构成自动交易指令；否决项 fail-closed。',
  };
}
