import type {
  HealthItem,
  OnboardingAnswers,
  SimulationPoint,
  TeachingSimulationResult,
} from './types';
import { marketLabels } from './types';

const round = (value: number, digits = 2) => Number(value.toFixed(digits));

function standardDeviation(values: number[]) {
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - average) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

function calculateDrawdown(points: SimulationPoint[]) {
  let peak = points[0].strategyValue;
  let worstValue = peak;
  let maxDrawdown = 0;
  let troughIndex = 0;
  let peakBeforeTrough = peak;

  points.forEach((point, index) => {
    if (point.strategyValue > peak) peak = point.strategyValue;
    const drawdown = (peak - point.strategyValue) / peak;
    if (drawdown > maxDrawdown) {
      maxDrawdown = drawdown;
      troughIndex = index;
      peakBeforeTrough = peak;
      worstValue = point.strategyValue;
    }
  });

  const recoveryIndex = points.findIndex((point, index) => (
    index > troughIndex && point.strategyValue >= peakBeforeTrough
  ));

  return {
    maxDrawdown: maxDrawdown * 100,
    worstValue,
    recoveryMonths: recoveryIndex === -1 ? null : recoveryIndex - troughIndex,
  };
}

function healthReport(
  totalReturn: number,
  maxDrawdown: number,
  sharpe: number,
  answers: OnboardingAnswers,
): HealthItem[] {
  const withinTolerance = maxDrawdown <= answers.maxDrawdown;
  return [
    {
      label: '收益能力',
      rating: totalReturn > 8 ? '良好' : totalReturn > 0 ? '一般' : '较差',
      tone: totalReturn > 8 ? 'good' : totalReturn > 0 ? 'watch' : 'risk',
      detail: '只代表合成教学路径，不代表未来可以获得同样收益。',
    },
    {
      label: '风险程度',
      rating: withinTolerance ? '可控' : '超过你的承受范围',
      tone: withinTolerance ? 'good' : 'risk',
      detail: `你的上限是 ${answers.maxDrawdown}%，本次教学路径最大回撤 ${round(maxDrawdown, 1)}%。`,
    },
    {
      label: '稳定程度',
      rating: sharpe >= 0.8 ? '良好' : sharpe >= 0.3 ? '一般' : '偏低',
      tone: sharpe >= 0.8 ? 'good' : 'watch',
      detail: '稳定度需要更多市场和更长时间交叉验证。',
    },
    {
      label: '数据可信度',
      rating: '教学级',
      tone: 'watch',
      detail: '当前使用透明的合成数据，只用于学习流程，不能作为投资证据。',
    },
    {
      label: '极端行情表现',
      rating: withinTolerance ? '仍需复核' : '较差',
      tone: withinTolerance ? 'watch' : 'risk',
      detail: '已插入一次虚拟冲击，但不等于覆盖所有真实危机。',
    },
    {
      label: '偷看未来检查',
      rating: '不适用',
      tone: 'neutral',
      detail: '合成教学数据不做真实历史验证；正式回测会单独执行未来函数检查。',
    },
    {
      label: '过度拟合风险',
      rating: '证据不足',
      tone: 'watch',
      detail: '目前没有样本外考试，禁止据此进入真钱交易。',
    },
  ];
}

export function runTeachingSimulation(answers: OnboardingAnswers): TeachingSimulationResult {
  const months = answers.horizon === 'months' ? 18 : answers.horizon === 'years' ? 36 : 60;
  const risk = answers.priority === 'protect' ? 0.65 : answers.priority === 'growth' ? 1.25 : 0.9;
  const marketBias = answers.market === 'us' ? 0.001 : answers.market === 'global' ? 0.0005 : answers.market === 'hk' ? -0.0004 : 0;
  const strategyDrift = 0.0052 + marketBias + (risk - 0.65) * 0.0024;
  const benchmarkDrift = 0.0054 + marketBias;
  const monthlyReturns: number[] = [];
  const points: SimulationPoint[] = [{
    period: 0,
    label: '开始',
    strategyValue: answers.virtualCapital,
    benchmarkValue: answers.virtualCapital,
  }];

  let strategyValue = answers.virtualCapital;
  let benchmarkValue = answers.virtualCapital;
  const shockMonth = Math.floor(months * 0.43);

  for (let month = 1; month <= months; month += 1) {
    const cycle = Math.sin(month * 1.31) * 0.009 * risk + Math.cos(month * 0.47) * 0.005;
    const strategyShock = month === shockMonth ? -0.075 * risk : month === shockMonth + 1 ? -0.025 * risk : 0;
    const benchmarkShock = month === shockMonth ? -0.105 : month === shockMonth + 1 ? -0.035 : 0;
    const strategyReturn = strategyDrift + cycle + strategyShock;
    const benchmarkReturn = benchmarkDrift + Math.sin(month * 1.07) * 0.014 + benchmarkShock;

    monthlyReturns.push(strategyReturn);
    strategyValue *= 1 + strategyReturn;
    benchmarkValue *= 1 + benchmarkReturn;
    points.push({
      period: month,
      label: `第 ${month} 月`,
      strategyValue: round(strategyValue),
      benchmarkValue: round(benchmarkValue),
    });
  }

  const totalReturn = (strategyValue / answers.virtualCapital - 1) * 100;
  const benchmarkReturn = (benchmarkValue / answers.virtualCapital - 1) * 100;
  const averageReturn = monthlyReturns.reduce((sum, value) => sum + value, 0) / monthlyReturns.length;
  const volatility = standardDeviation(monthlyReturns);
  const sharpe = volatility === 0 ? 0 : (averageReturn / volatility) * Math.sqrt(12);
  const drawdown = calculateDrawdown(points);
  const health = healthReport(totalReturn, drawdown.maxDrawdown, sharpe, answers);
  const beatsBenchmark = totalReturn > benchmarkReturn;

  return {
    title: answers.priority === 'protect' ? '长期稳健教学演示' : answers.priority === 'growth' ? '趋势成长教学演示' : '均衡组合教学演示',
    marketLabel: marketLabels[answers.market],
    totalReturn: round(totalReturn, 1),
    benchmarkReturn: round(benchmarkReturn, 1),
    maxDrawdown: round(drawdown.maxDrawdown, 1),
    recoveryMonths: drawdown.recoveryMonths,
    annualVolatility: round(volatility * Math.sqrt(12) * 100, 1),
    sharpe: round(sharpe, 2),
    finalValue: round(strategyValue),
    worstValue: round(drawdown.worstValue),
    points,
    health,
    supportReasons: [
      beatsBenchmark ? '教学路径的最终收益高于简单持有基准。' : '教学路径在冲击阶段的跌幅小于简单持有基准。',
      drawdown.maxDrawdown <= answers.maxDrawdown ? '最大回撤没有超过你填写的承受上限。' : '结果清楚暴露了风险上限不匹配的问题。',
      '所有参数固定生成，没有为了让曲线更漂亮而反复搜索。',
    ],
    challengeReasons: [
      '这是合成教学数据，不是真实历史行情，不能证明策略有效。',
      '没有完成样本外、跨市场和交易成本压力测试。',
      '一次虚拟冲击无法代表金融危机、停牌和流动性枯竭。',
      beatsBenchmark ? '跑赢基准也可能来自这段路径恰好适合当前参数。' : '复杂方法没有明显胜过简单持有，应质疑是否值得使用。',
    ],
    conclusion: '适合继续学习和观察，不适合直接使用真钱。',
  };
}

export function formatCurrency(value: number) {
  return new Intl.NumberFormat('zh-CN', {
    style: 'currency',
    currency: 'CNY',
    maximumFractionDigits: 0,
  }).format(value);
}
