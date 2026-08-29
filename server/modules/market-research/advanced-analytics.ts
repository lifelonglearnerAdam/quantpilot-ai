import type {
  ConfidenceInterval,
  DrawdownContribution,
  MarketRegimeLabel,
  MarketRegimeSnapshot,
  MonteCarloStress,
  NestedValidationScorecard,
  PerformanceAttribution,
  PriceBar,
  PurgedValidationReport,
  RegimeConditionalBucket,
  RegimeConditionalReport,
  ResearchReadinessGate,
  RiskAnalytics,
  ValidationCheck,
  WalkForwardFold,
  WalkForwardReport,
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

function dailyReturns(values: number[]) {
  const returns: number[] = [];
  for (let index = 1; index < values.length; index += 1) {
    const previous = values[index - 1];
    if (previous > 0) returns.push(values[index] / previous - 1);
  }
  return returns;
}

function percentile(sortedAscending: number[], p: number) {
  if (!sortedAscending.length) return 0;
  const rank = Math.min(sortedAscending.length - 1, Math.max(0, Math.floor((sortedAscending.length - 1) * p)));
  return sortedAscending[rank];
}

function rollingSharpe(returns: number[], window: number, cashDaily: number) {
  if (returns.length < window) return null;
  const slice = returns.slice(-window);
  const excess = slice.map((value) => value - cashDaily);
  const deviation = standardDeviation(excess);
  if (deviation === 0) return 0;
  return (mean(excess) / deviation) * Math.sqrt(252);
}

function moments(returns: number[]) {
  if (returns.length < 4) return { skewness: 0, excessKurtosis: 0 };
  const average = mean(returns);
  const centered = returns.map((value) => value - average);
  const second = mean(centered.map((value) => value ** 2));
  const third = mean(centered.map((value) => value ** 3));
  const fourth = mean(centered.map((value) => value ** 4));
  const sigma = Math.sqrt(second);
  if (sigma === 0) return { skewness: 0, excessKurtosis: 0 };
  return {
    skewness: third / (sigma ** 3),
    excessKurtosis: fourth / (sigma ** 4) - 3,
  };
}

function betaCorrelation(strategyReturns: number[], assetReturns: number[]) {
  const n = Math.min(strategyReturns.length, assetReturns.length);
  if (n < 20) return { beta: null as number | null, correlation: null as number | null };
  const a = strategyReturns.slice(-n);
  const b = assetReturns.slice(-n);
  const meanA = mean(a);
  const meanB = mean(b);
  let cov = 0;
  let varB = 0;
  let varA = 0;
  for (let index = 0; index < n; index += 1) {
    const da = a[index] - meanA;
    const db = b[index] - meanB;
    cov += da * db;
    varA += da * da;
    varB += db * db;
  }
  cov /= n;
  varA /= n;
  varB /= n;
  if (varB <= 0 || varA <= 0) return { beta: null, correlation: null };
  return {
    beta: cov / varB,
    correlation: cov / Math.sqrt(varA * varB),
  };
}

function mulberry32(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function runMonteCarloStress(returns: number[], options?: {
  paths?: number;
  horizonDays?: number;
  seed?: number;
}): MonteCarloStress {
  const paths = options?.paths ?? 400;
  const horizonDays = options?.horizonDays ?? Math.min(126, Math.max(21, returns.length));
  const seed = options?.seed ?? 20260723;
  if (returns.length < 20) {
    return {
      paths: 0,
      horizonDays,
      seed,
      medianEndingMultiple: 1,
      p5EndingMultiple: 1,
      p95EndingMultiple: 1,
      probabilityOfLossPercent: 0,
      probabilityMaxDrawdownOver20Percent: 0,
      expectedMaxDrawdownPercent: 0,
      summary: '样本过短，蒙特卡洛路径压力不可用。',
    };
  }

  const random = mulberry32(seed);
  const endings: number[] = [];
  const maxDrawdowns: number[] = [];
  let lossCount = 0;
  let dd20Count = 0;

  for (let path = 0; path < paths; path += 1) {
    let equity = 1;
    let peak = 1;
    let maxDd = 0;
    for (let day = 0; day < horizonDays; day += 1) {
      const sample = returns[Math.floor(random() * returns.length)];
      equity *= 1 + sample;
      peak = Math.max(peak, equity);
      maxDd = Math.max(maxDd, peak > 0 ? (peak - equity) / peak : 0);
    }
    endings.push(equity);
    maxDrawdowns.push(maxDd);
    if (equity < 1) lossCount += 1;
    if (maxDd >= 0.2) dd20Count += 1;
  }

  endings.sort((a, b) => a - b);
  const median = endings[Math.floor(endings.length * 0.5)] ?? 1;
  const p5 = endings[Math.floor(endings.length * 0.05)] ?? 1;
  const p95 = endings[Math.floor(endings.length * 0.95)] ?? 1;
  const expectedMaxDrawdownPercent = round(mean(maxDrawdowns) * 100);
  const probabilityOfLossPercent = round((lossCount / paths) * 100);
  const probabilityMaxDrawdownOver20Percent = round((dd20Count / paths) * 100);

  return {
    paths,
    horizonDays,
    seed,
    medianEndingMultiple: round(median, 3),
    p5EndingMultiple: round(p5, 3),
    p95EndingMultiple: round(p95, 3),
    probabilityOfLossPercent,
    probabilityMaxDrawdownOver20Percent,
    expectedMaxDrawdownPercent,
    summary: `MC ${paths}×${horizonDays}日 · 中位 ${round(median, 3)}x · P5 ${round(p5, 3)}x · 亏损概率 ${probabilityOfLossPercent}% · 回撤>20%概率 ${probabilityMaxDrawdownOver20Percent}%`,
  };
}

function blockBootstrapConfidence(
  returns: number[],
  cashDaily: number,
  options?: { samples?: number; blockSize?: number; seed?: number },
): ConfidenceInterval[] {
  if (returns.length < 40) return [];
  const samples = options?.samples ?? 300;
  const blockSize = options?.blockSize ?? 10;
  const random = mulberry32(options?.seed ?? 20260724);
  const cagrs: number[] = [];
  const sharpes: number[] = [];

  for (let sample = 0; sample < samples; sample += 1) {
    const path: number[] = [1];
    const bootReturns: number[] = [];
    while (bootReturns.length < returns.length) {
      const start = Math.floor(random() * Math.max(1, returns.length - blockSize));
      for (let offset = 0; offset < blockSize && bootReturns.length < returns.length; offset += 1) {
        bootReturns.push(returns[start + offset] ?? 0);
      }
    }
    bootReturns.forEach((value) => {
      path.push(path.at(-1)! * (1 + value));
    });
    const metrics = localMetrics(path, cashDaily);
    cagrs.push(metrics.cagrPercent);
    sharpes.push(metrics.sharpe);
  }

  cagrs.sort((a, b) => a - b);
  sharpes.sort((a, b) => a - b);
  const pointCagr = localMetrics(
    returns.reduce((acc, value) => {
      acc.push(acc.at(-1)! * (1 + value));
      return acc;
    }, [1]),
    cashDaily,
  );

  return [
    {
      metric: 'cagr',
      pointEstimate: pointCagr.cagrPercent,
      lower95: round(cagrs[Math.floor(samples * 0.025)] ?? pointCagr.cagrPercent),
      upper95: round(cagrs[Math.floor(samples * 0.975)] ?? pointCagr.cagrPercent),
      samples,
      method: 'block_bootstrap',
    },
    {
      metric: 'sharpe',
      pointEstimate: pointCagr.sharpe,
      lower95: round(sharpes[Math.floor(samples * 0.025)] ?? pointCagr.sharpe),
      upper95: round(sharpes[Math.floor(samples * 0.975)] ?? pointCagr.sharpe),
      samples,
      method: 'block_bootstrap',
    },
  ];
}

export function analyzeRisk(input: {
  values: number[];
  dates: string[];
  cashDaily: number;
  assetValues?: number[];
  scope?: 'out_of_sample' | 'full';
}): RiskAnalytics {
  const scope = input.scope ?? 'out_of_sample';
  const returns = dailyReturns(input.values);
  if (returns.length < 5) {
    return {
      scope,
      historicalVar95Percent: 0,
      historicalCvar95Percent: 0,
      sortino: 0,
      betaToAsset: null,
      correlationToAsset: null,
      rollingSharpe63: null,
      rollingSharpe252: null,
      timeUnderWaterPercent: 0,
      averageUnderWaterDays: 0,
      ulcerIndex: 0,
      skewness: 0,
      excessKurtosis: 0,
      monteCarlo: runMonteCarloStress(returns),
      confidence: [],
      summary: '样本过短，机构风险指标不可用。',
    };
  }

  const sorted = [...returns].sort((a, b) => a - b);
  const var95 = percentile(sorted, 0.05);
  const tail = sorted.filter((value) => value <= var95);
  const cvar95 = mean(tail.length ? tail : sorted.slice(0, Math.max(1, Math.floor(sorted.length * 0.05))));

  const downside = returns.map((value) => Math.min(0, value - input.cashDaily));
  const downsideDeviation = Math.sqrt(mean(downside.map((value) => value ** 2)));
  const excessAverage = mean(returns.map((value) => value - input.cashDaily));
  const sortino = downsideDeviation === 0 ? 0 : (excessAverage / downsideDeviation) * Math.sqrt(252);

  let peak = input.values[0];
  let underWaterDays = 0;
  let underWaterEpisodes = 0;
  let episodeLength = 0;
  let drawdownSquares = 0;
  input.values.forEach((value) => {
    if (value >= peak) {
      if (episodeLength > 0) {
        underWaterEpisodes += 1;
        episodeLength = 0;
      }
      peak = value;
    } else {
      underWaterDays += 1;
      episodeLength += 1;
      const dd = peak > 0 ? (peak - value) / peak : 0;
      drawdownSquares += dd * dd;
    }
  });
  if (episodeLength > 0) underWaterEpisodes += 1;

  const assetReturns = input.assetValues ? dailyReturns(input.assetValues) : [];
  const { beta, correlation } = betaCorrelation(returns, assetReturns);
  const { skewness, excessKurtosis } = moments(returns);
  const rolling63 = rollingSharpe(returns, 63, input.cashDaily);
  const rolling252 = rollingSharpe(returns, 252, input.cashDaily);
  const timeUnderWaterPercent = round((underWaterDays / Math.max(1, input.values.length - 1)) * 100);
  const averageUnderWaterDays = underWaterEpisodes === 0 ? 0 : round(underWaterDays / underWaterEpisodes, 1);
  const ulcerIndex = round(Math.sqrt(drawdownSquares / Math.max(1, input.values.length)) * 100);

  const monteCarlo = runMonteCarloStress(returns);
  const confidence = blockBootstrapConfidence(returns, input.cashDaily);
  const cagrCi = confidence.find((item) => item.metric === 'cagr');
  const summary = [
    `历史 95% VaR ${round(var95 * 100)}%/日`,
    `CVaR ${round(cvar95 * 100)}%/日`,
    `Sortino ${round(sortino)}`,
    beta === null ? 'β 样本不足' : `β ${round(beta)}`,
    `水下时间 ${timeUnderWaterPercent}%`,
    cagrCi ? `CAGR 95%CI [${cagrCi.lower95}, ${cagrCi.upper95}]` : 'CAGR CI 不足',
    monteCarlo.summary,
  ].join(' · ');

  return {
    scope,
    historicalVar95Percent: round(var95 * 100),
    historicalCvar95Percent: round(cvar95 * 100),
    sortino: round(sortino),
    betaToAsset: beta === null ? null : round(beta),
    correlationToAsset: correlation === null ? null : round(correlation),
    rollingSharpe63: rolling63 === null ? null : round(rolling63),
    rollingSharpe252: rolling252 === null ? null : round(rolling252),
    timeUnderWaterPercent,
    averageUnderWaterDays,
    ulcerIndex,
    skewness: round(skewness),
    excessKurtosis: round(excessKurtosis),
    monteCarlo,
    confidence,
    summary,
  };
}

function classifyRegimeLabelAt(bars: PriceBar[], endIndex: number): MarketRegimeLabel | 'unknown' {
  if (endIndex < 129) return 'unknown';
  const window = bars.slice(0, endIndex + 1);
  return classifyMarketRegime(window).label;
}

export function buildRegimeConditionalReport(input: {
  bars: PriceBar[];
  strategyValues: number[];
  cashDaily: number;
}): RegimeConditionalReport {
  const n = Math.min(input.bars.length, input.strategyValues.length);
  if (n < 160) {
    return {
      buckets: [],
      dominantLabel: 'unknown',
      summary: '样本不足以做体制条件绩效拆分。',
    };
  }

  const groups = new Map<MarketRegimeLabel | 'unknown', number[]>();
  for (let index = 130; index < n; index += 1) {
    const label = classifyRegimeLabelAt(input.bars, index);
    const prev = input.strategyValues[index - 1];
    const curr = input.strategyValues[index];
    if (!(prev > 0) || !(curr > 0)) continue;
    const daily = curr / prev;
    const list = groups.get(label) ?? [1];
    // rebuild path multiples within regime segments by chaining daily factors
    list.push(list.at(-1)! * daily);
    groups.set(label, list);
  }

  const titleMap: Record<MarketRegimeLabel | 'unknown', string> = {
    risk_on_trend: '风险开启',
    risk_off: '风险关闭',
    high_vol_chop: '高波动震荡',
    recovery: '修复反弹',
    neutral: '中性震荡',
    unknown: '未知',
  };

  const buckets: RegimeConditionalBucket[] = [...groups.entries()].map(([label, path]) => {
    const metrics = localMetrics(path, input.cashDaily);
    return {
      label,
      title: titleMap[label],
      tradingDays: Math.max(0, path.length - 1),
      cagrPercent: metrics.cagrPercent,
      maxDrawdownPercent: metrics.maxDrawdownPercent,
      sharpe: metrics.sharpe,
      totalReturnPercent: round(((path.at(-1) ?? 1) / (path[0] ?? 1) - 1) * 100),
    };
  }).sort((a, b) => b.tradingDays - a.tradingDays);

  const dominantLabel = buckets[0]?.label ?? 'unknown';
  const summary = buckets.length
    ? `体制条件绩效 ${buckets.length} 桶 · 主导 ${titleMap[dominantLabel]} · ${buckets.map((item) => `${item.title}:${item.cagrPercent}%`).join(' / ')}`
    : '体制条件绩效不可用';

  return { buckets, dominantLabel, summary };
}

export function classifyMarketRegime(bars: PriceBar[]): MarketRegimeSnapshot {
  if (bars.length < 130) {
    return {
      asOf: bars.at(-1)?.date ?? '—',
      label: 'neutral',
      title: '样本不足，状态未知',
      confidencePercent: 0,
      signals: [],
      detail: '至少需要约半年交易日才能做趋势与波动状态识别。',
    };
  }

  const closes = bars.map((bar) => bar.close);
  const last = closes.at(-1)!;
  const ma20 = mean(closes.slice(-20));
  const ma60 = mean(closes.slice(-60));
  const ma120 = mean(closes.slice(-120));
  const ret20 = (last / closes.at(-21)! - 1) * 100;
  const ret60 = (last / closes.at(-61)! - 1) * 100;
  const recentReturns = dailyReturns(closes.slice(-21));
  const vol20 = standardDeviation(recentReturns) * Math.sqrt(252) * 100;
  const longerReturns = dailyReturns(closes.slice(-126));
  const vol125 = standardDeviation(longerReturns) * Math.sqrt(252) * 100;

  const signals: MarketRegimeSnapshot['signals'] = [
    {
      name: '价格 vs MA60',
      value: `${last >= ma60 ? '上方' : '下方'} · ${round(((last / ma60) - 1) * 100)}%`,
      tone: last >= ma60 ? 'support' : 'challenge',
    },
    {
      name: 'MA20 / MA120',
      value: ma20 >= ma120 ? '短均线在上' : '短均线在下',
      tone: ma20 >= ma120 ? 'support' : 'challenge',
    },
    {
      name: '20日收益',
      value: `${round(ret20)}%`,
      tone: ret20 >= 0 ? 'support' : 'challenge',
    },
    {
      name: '20日年化波动',
      value: `${round(vol20)}%`,
      tone: vol20 >= vol125 * 1.25 ? 'challenge' : vol20 <= vol125 * 0.85 ? 'support' : 'neutral',
    },
  ];

  let label: MarketRegimeLabel = 'neutral';
  let title = '中性震荡';
  let confidence = 55;
  let detail = '趋势与波动信号互相抵消，不宜把单一状态当作交易指令。';

  const trendUp = last >= ma60 && ma20 >= ma120 && ret60 > 0;
  const trendDown = last < ma60 && ma20 < ma120 && ret60 < 0;
  const highVol = vol20 >= Math.max(22, vol125 * 1.2);
  const recovering = last >= ma20 && last < ma60 && ret20 > 0 && ret60 < 0;

  if (trendDown && highVol) {
    label = 'risk_off';
    title = '风险关闭 · 下跌+高波动';
    confidence = 78;
    detail = '价格位于中期均线下方且短期波动抬升，更接近防御或降仓状态。';
  } else if (trendDown) {
    label = 'risk_off';
    title = '风险关闭 · 趋势偏弱';
    confidence = 70;
    detail = '中期趋势向下；即使波动不高，也优先验证防守策略。';
  } else if (highVol && !trendUp) {
    label = 'high_vol_chop';
    title = '高波动震荡';
    confidence = 72;
    detail = '波动显著抬升但趋势未确认，趋势规则容易被反复打脸。';
  } else if (trendUp && !highVol) {
    label = 'risk_on_trend';
    title = '风险开启 · 趋势上行';
    confidence = 74;
    detail = '价格与均线结构偏多且波动未失控，趋势类规则相对更有环境。';
  } else if (recovering) {
    label = 'recovery';
    title = '修复反弹';
    confidence = 66;
    detail = '短期止跌反弹，但中期均线仍可能压制；更像修复而非新趋势确认。';
  }

  return {
    asOf: bars.at(-1)!.date,
    label,
    title,
    confidencePercent: confidence,
    signals,
    detail,
  };
}

export function buildWalkForwardReport(input: {
  dates: string[];
  strategyValues: number[];
  assetValues: number[];
  cashDaily: number;
  trainMinDays?: number;
  testDays?: number;
}): WalkForwardReport {
  const trainMinDays = input.trainMinDays ?? 756;
  const testDays = input.testDays ?? 252;
  const folds: WalkForwardFold[] = [];
  const total = input.strategyValues.length;
  if (total < trainMinDays + testDays) {
    return {
      method: 'expanding_train_fixed_test',
      trainMinDays,
      testDays,
      foldCount: 0,
      folds: [],
      averageTestCagrPercent: 0,
      averageTestSharpe: 0,
      passRatePercent: 0,
      worstFoldCagrPercent: 0,
      summary: `有效样本 ${total} 日，不足完成最小 walk-forward（训练≥${trainMinDays} + 测试${testDays}）。`,
    };
  }

  let trainEnd = trainMinDays - 1;
  let fold = 1;
  while (trainEnd + testDays < total) {
    const testStart = trainEnd + 1;
    const testEnd = Math.min(total - 1, testStart + testDays - 1);
    const testValues = input.strategyValues.slice(testStart, testEnd + 1);
    const testAsset = input.assetValues.slice(testStart, testEnd + 1);
    const testDates = input.dates.slice(testStart, testEnd + 1);
    if (testValues.length < 60) break;

    const metrics = localMetrics(testValues, input.cashDaily);
    const assetMetrics = localMetrics(testAsset, input.cashDaily);
    const versusAsset = round(metrics.cagrPercent - assetMetrics.cagrPercent);
    const versusCash = round(metrics.cagrPercent - input.cashDaily * 252 * 100);
    const passed = metrics.cagrPercent > 0 && versusCash > 0 && metrics.maxDrawdownPercent <= 35;
    folds.push({
      fold,
      trainStart: input.dates[0],
      trainEnd: input.dates[trainEnd],
      testStart: testDates[0],
      testEnd: testDates.at(-1)!,
      testTradingDays: testValues.length - 1,
      testCagrPercent: metrics.cagrPercent,
      testMaxDrawdownPercent: metrics.maxDrawdownPercent,
      testSharpe: metrics.sharpe,
      versusAssetCagrPercent: versusAsset,
      versusCashCagrPercent: versusCash,
      passed,
      note: passed ? '测试窗通过最低门槛' : '测试窗未同时满足收益为正、跑赢现金、回撤可控',
    });
    fold += 1;
    trainEnd += testDays;
  }

  if (!folds.length) {
    return {
      method: 'expanding_train_fixed_test',
      trainMinDays,
      testDays,
      foldCount: 0,
      folds: [],
      averageTestCagrPercent: 0,
      averageTestSharpe: 0,
      passRatePercent: 0,
      worstFoldCagrPercent: 0,
      summary: '无法切出完整 walk-forward 测试窗。',
    };
  }

  const averageTestCagrPercent = round(mean(folds.map((item) => item.testCagrPercent)));
  const averageTestSharpe = round(mean(folds.map((item) => item.testSharpe)));
  const passRatePercent = round((folds.filter((item) => item.passed).length / folds.length) * 100);
  const worstFoldCagrPercent = round(Math.min(...folds.map((item) => item.testCagrPercent)));
  const summary = `${folds.length} 个扩展训练窗 · 测试通过率 ${passRatePercent}% · 平均测试年化 ${averageTestCagrPercent}% · 最差窗 ${worstFoldCagrPercent}%`;

  return {
    method: 'expanding_train_fixed_test',
    trainMinDays,
    testDays,
    foldCount: folds.length,
    folds,
    averageTestCagrPercent,
    averageTestSharpe,
    passRatePercent,
    worstFoldCagrPercent,
    summary,
  };
}

function localMetrics(values: number[], cashDaily: number) {
  const returns = dailyReturns(values);
  if (returns.length < 2) {
    return { cagrPercent: 0, maxDrawdownPercent: 0, sharpe: 0 };
  }
  const years = returns.length / 252;
  const cagr = years > 0 && values[0] > 0 && values.at(-1)! > 0
    ? ((values.at(-1)! / values[0]) ** (1 / years)) - 1
    : 0;
  const excess = returns.map((value) => value - cashDaily);
  const deviation = standardDeviation(excess);
  const sharpe = deviation === 0 ? 0 : (mean(excess) / deviation) * Math.sqrt(252);
  let peak = values[0];
  let maxDrawdown = 0;
  values.forEach((value) => {
    peak = Math.max(peak, value);
    maxDrawdown = Math.max(maxDrawdown, peak > 0 ? (peak - value) / peak : 0);
  });
  return {
    cagrPercent: round(cagr * 100),
    maxDrawdownPercent: round(maxDrawdown * 100),
    sharpe: round(sharpe),
  };
}

/**
 * Expanding train / fixed test with purge+embargo gap between train end and test start.
 * This does not re-fit parameters; it only stress-tests path stability under label leakage control.
 */
/**
 * Lightweight return decomposition for long/flat equity strategies.
 * market = average invested * asset return
 * timing = residual active return before costs
 * cost = explicit fee/slippage drag
 */
export function buildPerformanceAttribution(input: {
  strategyValues: number[];
  assetValues: number[];
  averageInvestedPercent: number;
  costPercent: number;
  scope?: 'out_of_sample' | 'full';
}): PerformanceAttribution {
  const scope = input.scope ?? 'out_of_sample';
  if (input.strategyValues.length < 2 || input.assetValues.length < 2) {
    return {
      scope,
      totalReturnPercent: 0,
      marketContributionPercent: 0,
      timingContributionPercent: 0,
      costDragPercent: 0,
      residualPercent: 0,
      averageInvestedPercent: input.averageInvestedPercent,
      summary: '样本过短，归因不可用。',
    };
  }
  const strategyTotal = (input.strategyValues.at(-1)! / input.strategyValues[0] - 1) * 100;
  const assetTotal = (input.assetValues.at(-1)! / input.assetValues[0] - 1) * 100;
  const invested = Math.max(0, Math.min(100, input.averageInvestedPercent)) / 100;
  const marketContributionPercent = round(assetTotal * invested);
  const costDragPercent = -Math.abs(input.costPercent);
  const timingContributionPercent = round(strategyTotal - marketContributionPercent - costDragPercent);
  const residualPercent = round(strategyTotal - marketContributionPercent - timingContributionPercent - costDragPercent);
  return {
    scope,
    totalReturnPercent: round(strategyTotal),
    marketContributionPercent,
    timingContributionPercent,
    costDragPercent: round(costDragPercent),
    residualPercent,
    averageInvestedPercent: round(input.averageInvestedPercent),
    summary: `总收益 ${round(strategyTotal)}% ≈ 市场暴露 ${marketContributionPercent}% + 择时/主动 ${timingContributionPercent}% + 成本 ${round(costDragPercent)}%`,
  };
}

export function buildDrawdownContribution(input: {
  strategyValues: number[];
  assetValues: number[];
  dates: string[];
  averageInvestedPercent: number;
}): DrawdownContribution {
  if (input.strategyValues.length < 2) {
    return {
      peakDate: null,
      troughDate: null,
      strategyDrawdownPercent: 0,
      marketDrawdownPercent: 0,
      activeResidualPercent: 0,
      summary: '样本过短，回撤贡献不可用。',
    };
  }
  let peak = input.strategyValues[0];
  let peakIndex = 0;
  let maxDd = 0;
  let troughIndex = 0;
  input.strategyValues.forEach((value, index) => {
    if (value >= peak) {
      peak = value;
      peakIndex = index;
    } else if (peak > 0) {
      const dd = (peak - value) / peak;
      if (dd > maxDd) {
        maxDd = dd;
        troughIndex = index;
      }
    }
  });
  const marketSlice = input.assetValues.slice(peakIndex, troughIndex + 1);
  let marketPeak = marketSlice[0] ?? 1;
  let marketDd = 0;
  marketSlice.forEach((value) => {
    marketPeak = Math.max(marketPeak, value);
    if (marketPeak > 0) marketDd = Math.max(marketDd, (marketPeak - value) / marketPeak);
  });
  const invested = Math.max(0, Math.min(1, input.averageInvestedPercent / 100));
  const marketContribution = marketDd * invested;
  const activeResidual = maxDd - marketContribution;
  return {
    peakDate: input.dates[peakIndex] ?? null,
    troughDate: input.dates[troughIndex] ?? null,
    strategyDrawdownPercent: round(maxDd * 100),
    marketDrawdownPercent: round(marketContribution * 100),
    activeResidualPercent: round(activeResidual * 100),
    summary: `最大回撤 ${round(maxDd * 100)}% ≈ 市场暴露贡献 ${round(marketContribution * 100)}% + 主动残差 ${round(activeResidual * 100)}%（${input.dates[peakIndex] ?? '—'} → ${input.dates[troughIndex] ?? '—'}）`,
  };
}

export function buildResearchReadinessGate(input: {
  nestedScore: number;
  signalScore: number;
  capacitySharePercent: number | null;
  crisisCoverageCount: number;
  crisisTotal: number;
  verdictLevel: 'observe' | 'insufficient' | 'reject';
  realMoneyAllowed: false;
}): ResearchReadinessGate {
  const checklist = [
    {
      name: '嵌套验证',
      passed: input.nestedScore >= 55,
      detail: `评分 ${input.nestedScore}/100`,
    },
    {
      name: '信号质量',
      passed: input.signalScore >= 50,
      detail: `评分 ${input.signalScore}/100`,
    },
    {
      name: '容量边界',
      passed: input.capacitySharePercent === null || input.capacitySharePercent <= 5,
      detail: input.capacitySharePercent === null
        ? '容量未知'
        : `本金/ADV ${input.capacitySharePercent.toFixed(2)}%`,
    },
    {
      name: '危机窗口覆盖',
      passed: input.crisisTotal === 0 ? false : input.crisisCoverageCount / input.crisisTotal >= 0.5,
      detail: `${input.crisisCoverageCount}/${input.crisisTotal} 个历史危机窗口有样本`,
    },
    {
      name: '真钱关闭',
      passed: input.realMoneyAllowed === false,
      detail: '真实交易默认关闭',
    },
    {
      name: '裁决非否决',
      passed: input.verdictLevel !== 'reject',
      detail: `当前裁决 ${input.verdictLevel}`,
    },
  ];
  const passRatio = checklist.filter((item) => item.passed).length / checklist.length;
  const score = Math.round(
    input.nestedScore * 0.35
    + input.signalScore * 0.25
    + passRatio * 100 * 0.4,
  );
  const bounded = Math.max(0, Math.min(100, score));
  const grade: ResearchReadinessGate['grade'] =
    bounded >= 85 ? 'A'
      : bounded >= 70 ? 'B'
        : bounded >= 55 ? 'C'
          : bounded >= 40 ? 'D'
            : 'F';
  const blockers = checklist.filter((item) => !item.passed).map((item) => `${item.name}：${item.detail}`);
  return {
    score: bounded,
    grade,
    readyForSimulationOnly: bounded >= 55 && input.verdictLevel !== 'reject',
    blockers,
    checklist,
    summary: `研究就绪 ${bounded}/100（${grade}）${bounded >= 55 && input.verdictLevel !== 'reject' ? ' · 仅模拟可继续' : ' · 不建议升级'}`,
  };
}

export function buildNestedValidationScorecard(input: {
  walkForwardPassRatePercent: number;
  purgedPassRatePercent: number;
  sensitivityStable: boolean;
  validation: ValidationCheck[];
}): NestedValidationScorecard {
  const antiOverfitTotal = input.validation.length;
  const antiOverfitPassCount = input.validation.filter((item) => item.status === 'pass').length;
  const passRatio = antiOverfitTotal === 0 ? 0 : antiOverfitPassCount / antiOverfitTotal;
  const score = Math.round(
    input.walkForwardPassRatePercent * 0.35
    + input.purgedPassRatePercent * 0.25
    + passRatio * 100 * 0.25
    + (input.sensitivityStable ? 15 : 0),
  );
  const overallScore = Math.max(0, Math.min(100, score));
  const grade: NestedValidationScorecard['grade'] =
    overallScore >= 85 ? 'A'
      : overallScore >= 70 ? 'B'
        : overallScore >= 55 ? 'C'
          : overallScore >= 40 ? 'D'
            : 'F';
  return {
    walkForwardPassRatePercent: round(input.walkForwardPassRatePercent),
    purgedPassRatePercent: round(input.purgedPassRatePercent),
    sensitivityStable: input.sensitivityStable,
    antiOverfitPassCount,
    antiOverfitTotal,
    overallScore,
    grade,
    summary: `嵌套验证评分 ${overallScore}/100（${grade}）· WF ${round(input.walkForwardPassRatePercent)}% · 净化 ${round(input.purgedPassRatePercent)}% · 门禁 ${antiOverfitPassCount}/${antiOverfitTotal}`,
  };
}

export function buildPurgedValidationReport(input: {
  dates: string[];
  strategyValues: number[];
  cashDaily: number;
  trainMinDays?: number;
  testDays?: number;
  purgeDays?: number;
  embargoDays?: number;
}): PurgedValidationReport {
  const trainMinDays = input.trainMinDays ?? 756;
  const testDays = input.testDays ?? 126;
  const purgeDays = input.purgeDays ?? 20;
  const embargoDays = input.embargoDays ?? 5;
  const gap = purgeDays + embargoDays;
  const total = input.strategyValues.length;
  const cagrs: number[] = [];
  let passCount = 0;
  let foldCount = 0;

  if (total < trainMinDays + gap + testDays) {
    return {
      method: 'expanding_purged_embargo',
      foldCount: 0,
      purgeDays,
      embargoDays,
      passRatePercent: 0,
      averageTestCagrPercent: 0,
      worstFoldCagrPercent: 0,
      summary: `样本不足以做 purge=${purgeDays}/embargo=${embargoDays} 的净化滚动考试。`,
    };
  }

  let trainEnd = trainMinDays - 1;
  while (trainEnd + gap + testDays < total) {
    const testStart = trainEnd + gap + 1;
    const testEnd = Math.min(total - 1, testStart + testDays - 1);
    const testValues = input.strategyValues.slice(testStart, testEnd + 1);
    if (testValues.length < 40) break;
    const metrics = localMetrics(testValues, input.cashDaily);
    cagrs.push(metrics.cagrPercent);
    if (metrics.cagrPercent > 0 && metrics.maxDrawdownPercent <= 35) passCount += 1;
    foldCount += 1;
    trainEnd += testDays;
  }

  if (!foldCount) {
    return {
      method: 'expanding_purged_embargo',
      foldCount: 0,
      purgeDays,
      embargoDays,
      passRatePercent: 0,
      averageTestCagrPercent: 0,
      worstFoldCagrPercent: 0,
      summary: '无法切出带 purge/embargo 的测试窗。',
    };
  }

  const averageTestCagrPercent = round(mean(cagrs));
  const worstFoldCagrPercent = round(Math.min(...cagrs));
  const passRatePercent = round((passCount / foldCount) * 100);
  return {
    method: 'expanding_purged_embargo',
    foldCount,
    purgeDays,
    embargoDays,
    passRatePercent,
    averageTestCagrPercent,
    worstFoldCagrPercent,
    summary: `净化滚动 ${foldCount} 窗 · purge ${purgeDays}/embargo ${embargoDays} · 通过率 ${passRatePercent}% · 平均年化 ${averageTestCagrPercent}% · 最差 ${worstFoldCagrPercent}%`,
  };
}
