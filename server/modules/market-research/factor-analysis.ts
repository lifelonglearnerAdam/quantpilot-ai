import type {
  BacktestRequest,
  EquityPoint,
  FactorAnalysis,
  FactorIcMetric,
  FactorObservation,
  FactorTest,
  PriceBar,
} from '@shared/market-research.interface';

const round = (value: number, digits = 2) => Number(value.toFixed(digits));

function mean(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function standardDeviation(values: number[]) {
  if (values.length < 2) return 0;
  const average = mean(values);
  return Math.sqrt(mean(values.map((value) => (value - average) ** 2)));
}

function returnOver(bars: PriceBar[], index: number, lookback: number) {
  const base = bars[index - lookback]?.close;
  return base && base > 0 ? (bars[index].close / base - 1) * 100 : null;
}

function movingAverage(bars: PriceBar[], index: number, lookback: number) {
  if (index < lookback - 1) return null;
  return mean(bars.slice(index - lookback + 1, index + 1).map((bar) => bar.close));
}

function factorObservation(
  id: string,
  label: string,
  value: number | null,
  unit: string,
  supportAbove: number,
  positiveText: string,
  negativeText: string,
): FactorObservation {
  if (value === null || !Number.isFinite(value)) {
    return { id, label, value: null, unit, status: 'neutral', interpretation: '数据不足，暂不判断。' };
  }
  const status = value >= supportAbove ? 'support' : value <= -supportAbove ? 'challenge' : 'neutral';
  return {
    id,
    label,
    value: round(value),
    unit,
    status,
    interpretation: status === 'support' ? positiveText : status === 'challenge' ? negativeText : '处于中性区间，不能单独构成方向判断。',
  };
}

function riskObservation(
  id: string,
  label: string,
  value: number | null,
  supportMax: number,
  challengeMin: number,
  supportText: string,
  challengeText: string,
): FactorObservation {
  if (value === null || !Number.isFinite(value)) return { id, label, value: null, unit: '%', status: 'neutral', interpretation: '数据不足，暂不判断。' };
  const magnitude = Math.abs(value);
  const status = magnitude <= supportMax ? 'support' : magnitude >= challengeMin ? 'challenge' : 'neutral';
  return {
    id,
    label,
    value: round(value),
    unit: '%',
    status,
    interpretation: status === 'support' ? supportText : status === 'challenge' ? challengeText : '处于中等风险区间。',
  };
}

function pearson(xs: number[], ys: number[]) {
  const n = Math.min(xs.length, ys.length);
  if (n < 8) return null;
  const a = xs.slice(0, n);
  const b = ys.slice(0, n);
  const meanA = mean(a);
  const meanB = mean(b);
  let cov = 0;
  let varA = 0;
  let varB = 0;
  for (let index = 0; index < n; index += 1) {
    const da = a[index] - meanA;
    const db = b[index] - meanB;
    cov += da * db;
    varA += da * da;
    varB += db * db;
  }
  if (varA <= 0 || varB <= 0) return null;
  return cov / Math.sqrt(varA * varB);
}

function factorIcMetric(
  id: string,
  label: string,
  bars: PriceBar[],
  lookback: number,
  forwardDays: number,
): FactorIcMetric {
  const factors: number[] = [];
  const forwards: number[] = [];
  for (let index = lookback; index + forwardDays < bars.length; index += 1) {
    const factor = returnOver(bars, index, lookback);
    const base = bars[index].close;
    const forward = base > 0 ? (bars[index + forwardDays].close / base - 1) * 100 : null;
    if (factor === null || forward === null || !Number.isFinite(forward)) continue;
    factors.push(factor);
    forwards.push(forward);
  }
  if (factors.length < 40) {
    return {
      id,
      label,
      lookbackDays: lookback,
      forwardDays,
      sampleCount: factors.length,
      icMean: 0,
      icStd: 0,
      ir: 0,
      hitRatePercent: 0,
      halfLifeDays: null,
      decayCurve: [],
      warning: 'IC 样本不足，不报告夸大的预测力。',
    };
  }

  // Rolling IC over non-overlapping forward blocks approximates rank association stability.
  const window = Math.max(40, forwardDays * 2);
  const ics: number[] = [];
  for (let start = 0; start + window <= factors.length; start += Math.max(5, Math.floor(forwardDays / 2))) {
    const ic = pearson(factors.slice(start, start + window), forwards.slice(start, start + window));
    if (ic !== null) ics.push(ic);
  }
  const icMean = mean(ics.length ? ics : [pearson(factors, forwards) ?? 0]);
  const icStd = standardDeviation(ics.length > 1 ? ics : [icMean]);
  const ir = icStd === 0 ? 0 : icMean / icStd;
  const hitRatePercent = (factors.filter((factor, index) => (factor >= 0 && forwards[index] >= 0) || (factor < 0 && forwards[index] < 0)).length / factors.length) * 100;

  // Multi-horizon IC decay curve for the same lookback factor.
  const horizons = Array.from(new Set([
    Math.max(1, Math.floor(forwardDays / 4)),
    Math.max(2, Math.floor(forwardDays / 2)),
    forwardDays,
    forwardDays * 2,
    forwardDays * 3,
  ])).filter((horizon) => horizon >= 1 && horizon <= 180).sort((a, b) => a - b);
  const decayCurve = horizons.map((horizon) => {
    const horizonFactors: number[] = [];
    const horizonForwards: number[] = [];
    for (let index = lookback; index + horizon < bars.length; index += 1) {
      const factor = returnOver(bars, index, lookback);
      const base = bars[index].close;
      const forward = base > 0 ? (bars[index + horizon].close / base - 1) * 100 : null;
      if (factor === null || forward === null || !Number.isFinite(forward)) continue;
      horizonFactors.push(factor);
      horizonForwards.push(forward);
    }
    const ic = pearson(horizonFactors, horizonForwards);
    return {
      horizonDays: horizon,
      icMean: round(ic ?? 0, 3),
      sampleCount: horizonFactors.length,
    };
  }).filter((point) => point.sampleCount >= 20);

  // Half-life from decay curve when IC falls below half of first positive horizon.
  let halfLifeDays: number | null = null;
  if (decayCurve.length >= 2) {
    const baseIc = decayCurve[0]?.icMean ?? 0;
    if (Math.abs(baseIc) > 1e-6) {
      const target = Math.abs(baseIc) / 2;
      const crossed = decayCurve.find((point, index) => index > 0 && Math.abs(point.icMean) <= target);
      halfLifeDays = crossed ? crossed.horizonDays : null;
    }
  } else if (ics.length >= 6) {
    const first = mean(ics.slice(0, Math.floor(ics.length / 2)));
    const second = mean(ics.slice(Math.floor(ics.length / 2)));
    if (Math.abs(first) > 1e-6) {
      const ratio = Math.abs(second / first);
      const stepDays = Math.max(5, Math.floor(forwardDays / 2));
      if (ratio > 0 && ratio < 1) {
        const steps = -Math.log(ratio) / Math.log(2);
        halfLifeDays = round(steps * stepDays, 1);
      }
    }
  }

  return {
    id,
    label,
    lookbackDays: lookback,
    forwardDays,
    sampleCount: factors.length,
    icMean: round(icMean, 3),
    icStd: round(icStd, 3),
    ir: round(ir, 3),
    hitRatePercent: round(hitRatePercent),
    halfLifeDays,
    decayCurve,
    warning: Math.abs(icMean) < 0.02
      ? '平均 IC 接近 0，因子方向不稳定。'
      : halfLifeDays === null
        ? 'IC/IR 为重叠窗口探索性统计；未观测到清晰衰减半衰期。'
        : `IC/IR 为探索性统计；估计半衰期约 ${halfLifeDays} 日。`,
  };
}

function forwardTest(
  id: string,
  label: string,
  bars: PriceBar[],
  lookback: number,
  forwardDays: number,
): FactorTest {
  const positive: number[] = [];
  const negative: number[] = [];
  for (let index = lookback; index + forwardDays < bars.length; index += 1) {
    const factor = returnOver(bars, index, lookback);
    const base = bars[index].close;
    const forward = base > 0 ? (bars[index + forwardDays].close / base - 1) * 100 : null;
    if (factor === null || forward === null || !Number.isFinite(forward)) continue;
    (factor >= 0 ? positive : negative).push(forward);
  }
  const positiveAverage = mean(positive);
  const negativeAverage = mean(negative);
  const advantage = positiveAverage - negativeAverage;
  const warning = positive.length < 40 || negative.length < 40
    ? '分组样本不足，结果只能作为探索性证据。'
    : Math.abs(advantage) < 0.5
      ? '正负分组差异很小，未观察到稳定优势。'
      : '这是历史条件分组，不代表未来必然有效。';
  return {
    id,
    label,
    lookbackDays: lookback,
    forwardDays,
    positiveObservations: positive.length,
    negativeObservations: negative.length,
    positiveAverageForwardReturnPercent: round(positiveAverage),
    negativeAverageForwardReturnPercent: round(negativeAverage),
    advantagePercent: round(advantage),
    warning,
  };
}

export function analyzeFactors(
  bars: PriceBar[],
  curve: EquityPoint[],
  request: BacktestRequest,
  estimatedTotalCost: number,
): FactorAnalysis {
  const latestIndex = bars.length - 1;
  const latest = bars.at(-1);
  const returns20 = bars.slice(-21).map((bar, index, window) => index === 0 ? null : bar.close / window[index - 1].close - 1).filter((value): value is number => value !== null);
  const averageAmount20 = mean(bars.slice(-20).map((bar) => bar.amount ?? bar.close * bar.volume));
  const historicalPeak = Math.max(...bars.map((bar) => bar.close));
  const drawdown = latest && historicalPeak > 0 ? latest.close / historicalPeak - 1 : 0;
  const trend200 = latest ? movingAverage(bars, latestIndex, 200) : null;
  const momentum20 = latest ? returnOver(bars, latestIndex, 20) : null;
  const momentum60 = latest ? returnOver(bars, latestIndex, 60) : null;
  const momentum120 = latest ? returnOver(bars, latestIndex, 120) : null;
  const volatility20 = standardDeviation(returns20) * Math.sqrt(252) * 100;
  const observations: FactorObservation[] = [
    factorObservation('momentum20', '20日动量', momentum20, '%', 3, '短期价格强度偏正。', '短期价格强度偏弱。'),
    factorObservation('momentum60', '60日动量', momentum60, '%', 5, '中期趋势偏正。', '中期趋势偏弱。'),
    factorObservation('momentum120', '120日动量', momentum120, '%', 8, '中长期趋势偏正。', '中长期趋势偏弱。'),
    factorObservation('trend200', '相对200日均线', latest && trend200 ? (latest.close / trend200 - 1) * 100 : null, '%', 3, '价格位于长期均线上方。', '价格位于长期均线下方。'),
    riskObservation('volatility20', '20日年化波动率', volatility20, 15, 25, '波动率处于较低区间。', '波动率偏高，仓位风险需要单独评估。'),
    riskObservation('drawdown', '从历史峰值回撤', drawdown * 100, 5, 15, '当前仍接近历史高位。', '当前处于明显水下阶段。'),
    factorObservation('liquidity20', '20日平均成交额', averageAmount20, '元/日', 0, '成交额仅用于流动性描述。', '成交额仅用于流动性描述。'),
  ];
  const tests = [
    forwardTest('momentum20_forward20', '20日动量 → 20日未来收益', bars, 20, 20),
    forwardTest('momentum60_forward60', '60日动量 → 60日未来收益', bars, 60, 60),
    forwardTest('trend200_forward60', '200日趋势 → 60日未来收益', bars, 200, 60),
  ];
  const icMetrics = [
    factorIcMetric('ic_momentum20_forward20', '20日动量 IC/IR', bars, 20, 20),
    factorIcMetric('ic_momentum60_forward60', '60日动量 IC/IR', bars, 60, 60),
    factorIcMetric('ic_trend200_forward60', '200日趋势 IC/IR', bars, 200, 60),
  ];
  const averagePosition = mean(curve.map((point) => point.positionPercent));
  const warnings = [
    '因子使用价格与成交量的可审计历史数据；没有接入财报、估值或另类数据因子。',
    '分组检验采用历史信号之后的固定未来窗口，不用于挑选本次策略参数。',
    '未来收益窗口存在重叠，分组结果与 IC/IR 属于探索性描述，不报告夸大的显著性结论。',
    ...(bars.length < 756 ? ['当前标的不足约三年交易日，因子结论稳定性有限。'] : []),
    ...(averageAmount20 === 0 ? ['成交额缺失，流动性因子不可用。'] : []),
  ];
  return {
    asOf: latest?.date ?? request.endDate,
    method: '滚动窗口的价格动量、趋势、波动率、回撤和成交额描述；固定未来窗口分组检验；滚动 Pearson IC/IR。',
    observations,
    tests,
    icMetrics,
    decomposition: {
      averageInvestedPercent: round(averagePosition),
      averageCashPercent: round(100 - averagePosition),
      estimatedCostPercent: request.initialCapital > 0 ? round(estimatedTotalCost / request.initialCapital * 100) : 0,
    },
    warnings,
  };
}
