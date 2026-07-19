import type { BacktestResult, ResearchWorkflow, ResearchWorkflowStage } from '@shared/market-research.interface';

const percent = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;

export function buildResearchWorkflow(result: Pick<BacktestResult, 'metrics' | 'comparison' | 'execution' | 'validation' | 'factorAnalysis' | 'verdict' | 'data' | 'generatedAt'>): ResearchWorkflow {
  const oos = result.metrics.outOfSample;
  const factorTests = result.factorAnalysis.tests;
  const factorEdge = factorTests.length ? Math.max(...factorTests.map((test) => test.advantagePercent)) : 0;
  const failedChecks = result.validation.filter((check) => check.status === 'fail');
  const warningChecks = result.validation.filter((check) => check.status === 'warning');
  const stages: ResearchWorkflowStage[] = [
    {
      id: 'market', role: '市场分析师', title: '价格与市场状态', status: result.data.primary.provider === 'snapshot' ? 'warning' : 'complete',
      summary: `${result.data.actualStartDate} 至 ${result.data.actualEndDate}，${result.data.tradingDays} 个交易日。`,
      evidence: [`数据源：${result.data.primary.providerLabel}`, `样本外年化：${percent(oos.cagrPercent)}`, `样本外回撤：-${oos.maxDrawdownPercent.toFixed(2)}%`],
    },
    {
      id: 'technical', role: '技术分析师', title: '趋势、动量与波动', status: factorTests.length ? 'complete' : 'warning',
      summary: `因子记录 ${result.factorAnalysis.observations.length} 项，固定未来窗口检验 ${factorTests.length} 项。`,
      evidence: result.factorAnalysis.observations.slice(0, 4).map((factor) => `${factor.label}：${factor.value === null ? '缺失' : `${factor.value}${factor.unit}`}`),
    },
    {
      id: 'data_quality', role: '数据审计员', title: '数据质量与时序隔离', status: failedChecks.length ? 'blocked' : warningChecks.length ? 'warning' : 'complete',
      summary: failedChecks.length ? `${failedChecks.length} 项门禁失败，不能升级为真实交易。` : '未发现未来数据泄漏。',
      evidence: [...failedChecks, ...warningChecks].slice(0, 3).map((check) => `${check.name}：${check.detail}`),
    },
    {
      id: 'bull', role: '看多研究员', title: '支持证据', status: oos.cagrPercent > 0 ? 'complete' : 'warning',
      summary: oos.cagrPercent > 0 ? `样本外仍有 ${percent(oos.cagrPercent)} 年化收益。` : '样本外收益没有转正。',
      evidence: [result.comparison.honestConclusion, `相对现金：${percent(result.comparison.versusCashOosCagrPercent)}`],
    },
    {
      id: 'bear', role: '看空研究员', title: '反方证据', status: result.comparison.versusGoldOosCagrPercent <= 0 || factorEdge <= 0 ? 'blocked' : 'warning',
      summary: result.comparison.versusGoldOosCagrPercent <= 0 ? `样本外落后黄金 ${percent(Math.abs(result.comparison.versusGoldOosCagrPercent))}。` : '相对黄金仍需更多窗口验证。',
      evidence: [`最大回撤：-${oos.maxDrawdownPercent.toFixed(2)}%`, ...factorTests.slice(0, 2).map((test) => `${test.label}差值 ${percent(test.advantagePercent)}`)],
    },
    {
      id: 'risk', role: '风险团队', title: '压力与执行成本', status: result.execution.estimatedTotalCost > 0 ? 'complete' : 'warning',
      summary: `${result.execution.tradeCount} 次交易，估算摩擦 ${result.execution.estimatedTotalCost.toFixed(0)} 元。`,
      evidence: [`换手：${result.execution.totalTurnoverPercent.toFixed(2)}%`, `最差单日：${percent(oos.worstDayPercent)}`, result.execution.executionRule],
    },
    {
      id: 'trader', role: '交易员', title: '可执行性审查', status: result.verdict.realMoneyAllowed ? 'complete' : 'blocked',
      summary: result.verdict.realMoneyAllowed ? '满足当前研究门禁，可进入更严格的模拟观察。' : '真实资金开关保持关闭。',
      evidence: [result.execution.signalRule, result.execution.executionRule, ...(result.factorAnalysis.warnings.slice(0, 1))],
    },
    {
      id: 'portfolio', role: '组合经理', title: '最终批准', status: result.verdict.level === 'observe' ? 'complete' : 'blocked',
      summary: result.verdict.title,
      evidence: [result.verdict.detail, `最佳简单基准：${result.comparison.bestSimpleBenchmark}`],
    },
  ];
  const action = result.verdict.level === 'observe' ? 'continue_research' : result.verdict.level === 'insufficient' ? 'simulation_only' : 'reject';
  const label = action === 'continue_research' ? '继续研究' : action === 'simulation_only' ? '仅模拟观察' : '拒绝进入交易';
  return {
    framework: 'trading_agents_inspired',
    generatedAt: result.generatedAt,
    stages,
    debate: {
      bull: stages.find((stage) => stage.id === 'bull')?.summary ?? '无支持证据',
      bear: stages.find((stage) => stage.id === 'bear')?.summary ?? '无反方证据',
      judge: result.verdict.detail,
    },
    portfolioDecision: {
      action,
      label,
      confidencePercent: Math.max(5, Math.min(95, Math.round(50 + (oos.sharpe * 12) - (failedChecks.length * 15)))),
      rationale: result.comparison.honestConclusion,
      invalidation: '样本外相对现金转负、数据源不可追溯、成交摩擦超出假设或门禁出现新失败。',
    },
    memory: {
      keyLessons: [result.comparison.honestConclusion, `本次交易成本约 ${result.execution.estimatedTotalCost.toFixed(0)} 元`, ...result.factorAnalysis.warnings.slice(0, 2)],
      nextReview: '下一次回测应优先检查滚动窗口、因子分组稳定性和简单基准，而不是继续调参。',
    },
  };
}
