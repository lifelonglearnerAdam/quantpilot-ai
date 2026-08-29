import { randomUUID } from 'node:crypto';

import type {
  BacktestRequest,
  BacktestResult,
  BenchmarkResult,
  CommitteeView,
  DataSourceInfo,
  EquityPoint,
  MetricSet,
  PhaseMetrics,
  PriceBar,
  RotationAnalysis,
  RotationRankingItem,
  RotationRebalanceSnapshot,
  SensitivityResult,
  StrategyId,
  StressTestResult,
  TradeRecord,
  ValidationCheck,
} from '@shared/market-research.interface';
import {
  analyzeRisk,
  buildDrawdownContribution,
  buildNestedValidationScorecard,
  buildPerformanceAttribution,
  buildPurgedValidationReport,
  buildRegimeConditionalReport,
  buildResearchReadinessGate,
  buildWalkForwardReport,
  classifyMarketRegime,
} from './advanced-analytics';
import { ASSET_CATALOG, STRATEGIES, type IndustryEtfDefinition } from './asset-catalog';
import { analyzeFactors } from './factor-analysis';
import { buildResearchWorkflow } from './research-workflow';

interface SimulationPoint {
  date: string;
  value: number;
  position: number;
}

interface SimulationOutput {
  points: SimulationPoint[];
  trades: TradeRecord[];
  totalCost: number;
  totalTurnoverPercent: number;
  rotationAnalysis?: RotationAnalysis;
}

interface RotationSeriesInput {
  definition: IndustryEtfDefinition;
  bars: PriceBar[];
  source: DataSourceInfo;
}

interface EngineInput {
  request: BacktestRequest;
  assetBars: PriceBar[];
  goldBars: PriceBar[];
  assetSource: DataSourceInfo;
  goldSource: DataSourceInfo;
  rotationSeries?: RotationSeriesInput[];
}

const round = (value: number, digits = 2) => Number(value.toFixed(digits));

function standardDeviation(values: number[]) {
  if (!values.length) return 0;
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + ((value - average) ** 2), 0) / values.length;
  return Math.sqrt(variance);
}

function movingAverage(prefix: number[], endIndex: number, window: number) {
  if (endIndex < window - 1) return null;
  const start = endIndex - window + 1;
  return (prefix[endIndex + 1] - prefix[start]) / window;
}

function buildPrefix(values: number[]) {
  const prefix = [0];
  values.forEach((value) => prefix.push(prefix.at(-1)! + value));
  return prefix;
}

function simulateBuyAndHold(bars: PriceBar[], request: BacktestRequest): SimulationOutput {
  const costRate = (request.feeBps + request.slippageBps) / 10_000;
  const initialCost = request.initialCapital * costRate;
  let value = request.initialCapital - initialCost;
  const points: SimulationPoint[] = [{ date: bars[0].date, value: request.initialCapital, position: 1 }];
  for (let index = 1; index < bars.length; index += 1) {
    value *= bars[index].close / bars[index - 1].close;
    points.push({ date: bars[index].date, value, position: 1 });
  }
  return {
    points,
    trades: [{
      date: bars[0].date,
      signalDate: bars[0].date,
      action: 'buy',
      price: bars[0].close,
      positionBeforePercent: 0,
      positionAfterPercent: 100,
      turnoverPercent: 100,
      estimatedCost: round(initialCost),
      reason: '期初按固定规则买入并持有；没有使用未来行情。',
    }],
    totalCost: initialCost,
    totalTurnoverPercent: 100,
  };
}

function simulateSma(
  bars: PriceBar[],
  request: BacktestRequest,
  shortWindow: number,
  longWindow: number,
): SimulationOutput {
  const closes = bars.map((bar) => bar.close);
  const prefix = buildPrefix(closes);
  const cashDaily = ((1 + request.cashYieldPercent / 100) ** (1 / 252)) - 1;
  const costRate = (request.feeBps + request.slippageBps) / 10_000;
  const points: SimulationPoint[] = [{ date: bars[0].date, value: request.initialCapital, position: 0 }];
  const trades: TradeRecord[] = [];
  let value = request.initialCapital;
  let position = 0;
  let totalCost = 0;
  let totalTurnoverPercent = 0;

  for (let index = 1; index < bars.length; index += 1) {
    const assetReturn = (bars[index].close / bars[index - 1].close) - 1;
    value *= 1 + (position * assetReturn) + ((1 - position) * cashDaily);

    const signalIndex = index - 1;
    const shortAverage = movingAverage(prefix, signalIndex, shortWindow);
    const longAverage = movingAverage(prefix, signalIndex, longWindow);
    const nextPosition = shortAverage !== null && longAverage !== null && shortAverage > longAverage ? 1 : 0;
    if (nextPosition !== position) {
      const turnover = Math.abs(nextPosition - position);
      const cost = value * turnover * costRate;
      value -= cost;
      totalCost += cost;
      totalTurnoverPercent += turnover * 100;
      trades.push({
        date: bars[index].date,
        signalDate: bars[signalIndex].date,
        action: nextPosition > position ? 'buy' : 'sell',
        price: bars[index].close,
        positionBeforePercent: position * 100,
        positionAfterPercent: nextPosition * 100,
        turnoverPercent: turnover * 100,
        estimatedCost: round(cost),
        reason: nextPosition > position
          ? `${shortWindow} 日均线在前一交易日高于 ${longWindow} 日均线，下一交易日收盘执行。`
          : `${shortWindow} 日均线在前一交易日不再高于 ${longWindow} 日均线，下一交易日收盘退出。`,
      });
      position = nextPosition;
    }
    points.push({ date: bars[index].date, value, position });
  }
  return { points, trades, totalCost, totalTurnoverPercent };
}

function alignGoldCloses(assetBars: PriceBar[], goldBars: PriceBar[]) {
  const output: number[] = [];
  let goldIndex = 0;
  let latest = goldBars[0].close;
  for (const assetBar of assetBars) {
    while (goldIndex < goldBars.length && goldBars[goldIndex].date <= assetBar.date) {
      latest = goldBars[goldIndex].close;
      goldIndex += 1;
    }
    output.push(latest);
  }
  return output;
}

function simulateMonthlyAllocation(
  bars: PriceBar[],
  goldBars: PriceBar[],
  request: BacktestRequest,
): SimulationOutput {
  const goldCloses = alignGoldCloses(bars, goldBars);
  const cashDaily = ((1 + request.cashYieldPercent / 100) ** (1 / 252)) - 1;
  const costRate = (request.feeBps + request.slippageBps) / 10_000;
  const initialTurnover = 0.8;
  const initialCost = request.initialCapital * initialTurnover * costRate;
  const afterInitialCost = request.initialCapital - initialCost;
  let assetValue = afterInitialCost * 0.5;
  let goldValue = afterInitialCost * 0.3;
  let cashValue = afterInitialCost * 0.2;
  let totalCost = initialCost;
  let totalTurnoverPercent = initialTurnover * 100;
  const points: SimulationPoint[] = [{ date: bars[0].date, value: request.initialCapital, position: 0.8 }];
  const trades: TradeRecord[] = [{
    date: bars[0].date,
    signalDate: bars[0].date,
    action: 'rebalance',
    price: bars[0].close,
    positionBeforePercent: 0,
    positionAfterPercent: 80,
    turnoverPercent: 80,
    estimatedCost: round(initialCost),
    reason: '按预先写明的 50% 目标资产、30% 黄金、20% 现金配置建仓。',
  }];

  for (let index = 1; index < bars.length; index += 1) {
    assetValue *= bars[index].close / bars[index - 1].close;
    goldValue *= goldCloses[index] / goldCloses[index - 1];
    cashValue *= 1 + cashDaily;
    let totalValue = assetValue + goldValue + cashValue;
    const riskyBefore = (assetValue + goldValue) / totalValue;
    const currentMonth = bars[index].date.slice(0, 7);
    const previousMonth = bars[index - 1].date.slice(0, 7);
    if (currentMonth !== previousMonth) {
      const targetAsset = totalValue * 0.5;
      const targetGold = totalValue * 0.3;
      const tradedAmount = Math.abs(targetAsset - assetValue) + Math.abs(targetGold - goldValue);
      const cost = tradedAmount * costRate;
      totalValue -= cost;
      totalCost += cost;
      const turnoverPercent = tradedAmount / (totalValue + cost) * 100;
      totalTurnoverPercent += turnoverPercent;
      assetValue = totalValue * 0.5;
      goldValue = totalValue * 0.3;
      cashValue = totalValue * 0.2;
      trades.push({
        date: bars[index].date,
        signalDate: bars[index - 1].date,
        action: 'rebalance',
        price: bars[index].close,
        positionBeforePercent: riskyBefore * 100,
        positionAfterPercent: 80,
        turnoverPercent,
        estimatedCost: round(cost),
        reason: '月度规则在月初首个交易日收盘再平衡，不依据当日收盘后的未来信息选参数。',
      });
    }
    points.push({
      date: bars[index].date,
      value: assetValue + goldValue + cashValue,
      position: (assetValue + goldValue) / (assetValue + goldValue + cashValue),
    });
  }
  return { points, trades, totalCost, totalTurnoverPercent };
}

function alignSeriesCloses(timeline: PriceBar[], bars: PriceBar[]) {
  const closes: Array<number | null> = [];
  let barIndex = 0;
  let latest: number | null = null;
  for (const bar of timeline) {
    while (barIndex < bars.length && bars[barIndex].date <= bar.date) {
      const close = bars[barIndex].close;
      if (Number.isFinite(close) && close > 0) latest = close;
      barIndex += 1;
    }
    closes.push(latest);
  }
  return closes;
}

function topMomentum(
  series: Array<{ definition: IndustryEtfDefinition; closes: Array<number | null> }>,
  signalIndex: number,
  lookback: number,
  selectedCount: number,
) {
  const ranking = series.flatMap(({ definition, closes }) => {
    const current = closes[signalIndex];
    const previous = closes[signalIndex - lookback];
    if (typeof current !== 'number' || typeof previous !== 'number' || previous <= 0) return [];
    return [{
      rank: 0,
      code: definition.code,
      name: definition.name,
      sector: definition.sector,
      momentumPercent: ((current / previous) - 1) * 100,
      selected: false,
    } satisfies RotationRankingItem];
  }).sort((left, right) => {
    if (right.momentumPercent !== left.momentumPercent) return right.momentumPercent - left.momentumPercent;
    return left.code.localeCompare(right.code);
  }).map((item, index) => ({ ...item, rank: index + 1 }));
  const selectedCodes = new Set(ranking.slice(0, selectedCount).map((item) => item.code));
  return {
    ranking: ranking.map((item) => ({ ...item, selected: selectedCodes.has(item.code) })),
    selectedCodes: [...selectedCodes],
  };
}

function rotationEligibilityStart(
  timeline: PriceBar[],
  requestedStartDate: string,
  rotationSeries: RotationSeriesInput[],
) {
  const lookback = Number(STRATEGIES.industry_top2_6m_sma120.parameters.momentumLookbackDays);
  const aligned = rotationSeries.map((series) => alignSeriesCloses(timeline, series.bars));
  for (let index = lookback; index < timeline.length; index += 1) {
    if (timeline[index].date < requestedStartDate) continue;
    const complete = aligned.every((closes) => (
      typeof closes[index] === 'number'
      && typeof closes[index - lookback] === 'number'
      && closes[index - lookback]! > 0
    ));
    if (complete) return timeline[index].date;
  }
  return null;
}

function simulateIndustryRotation(
  allBars: PriceBar[],
  reportStartIndex: number,
  reportEndIndex: number,
  request: BacktestRequest,
  rotationSeries: RotationSeriesInput[],
): SimulationOutput {
  const lookback = Number(STRATEGIES.industry_top2_6m_sma120.parameters.momentumLookbackDays);
  const marketSmaDays = Number(STRATEGIES.industry_top2_6m_sma120.parameters.marketSmaDays);
  const selectedCount = Number(STRATEGIES.industry_top2_6m_sma120.parameters.selectedCount);
  const marketPrefix = buildPrefix(allBars.map((bar) => bar.close));
  const alignedSeries = rotationSeries.map((series) => ({
    definition: series.definition,
    closes: alignSeriesCloses(allBars, series.bars),
  }));
  const cashDaily = ((1 + request.cashYieldPercent / 100) ** (1 / 252)) - 1;
  const costRate = (request.feeBps + request.slippageBps) / 10_000;
  const points: SimulationPoint[] = [];
  const trades: TradeRecord[] = [];
  const rebalanceSnapshots: RotationRebalanceSnapshot[] = [];
  let value = request.initialCapital;
  let cashValue = request.initialCapital;
  const holdings = new Map<string, number>();
  let totalCost = 0;
  let totalTurnoverPercent = 0;
  let latestSignal: {
    signalDate: string;
    executionDate: string | null;
    riskOn: boolean;
    marketClose: number;
    marketSma: number | null;
    ranking: RotationRankingItem[];
    selectedCodes: string[];
  } | null = null;

  // Build the portfolio only from the requested start date. Earlier bars are used solely as signal warm-up.
  for (let index = reportStartIndex; index <= reportEndIndex; index += 1) {
    const isFirstPoint = index === reportStartIndex;
    if (index > reportStartIndex) {
      for (const series of alignedSeries) {
        const previousClose = series.closes[index - 1];
        const currentClose = series.closes[index];
        const heldValue = holdings.get(series.definition.code) ?? 0;
        if (heldValue > 0 && previousClose !== null && currentClose !== null && previousClose > 0) {
          holdings.set(series.definition.code, heldValue * currentClose / previousClose);
        }
      }
      cashValue *= 1 + cashDaily;
      value = cashValue + [...holdings.values()].reduce((sum, item) => sum + item, 0);
    }

    if (index > 0) {
      const previousBar = allBars[index - 1];
      const currentBar = allBars[index];
      if (currentBar.date.slice(0, 7) !== previousBar.date.slice(0, 7)) {
        const signalIndex = index - 1;
        const marketSma = movingAverage(marketPrefix, signalIndex, marketSmaDays);
        const marketClose = allBars[signalIndex].close;
        const signal = topMomentum(alignedSeries, signalIndex, lookback, selectedCount);
        const riskOn = marketSma !== null && marketClose >= marketSma && signal.ranking.length === alignedSeries.length;
        const selectedCodes = riskOn ? signal.selectedCodes : [];
        latestSignal = {
          signalDate: allBars[signalIndex].date,
          executionDate: currentBar.date,
          riskOn,
          marketClose,
          marketSma,
          ranking: signal.ranking,
          selectedCodes,
        };
        const targetValue = value;
        const investedBefore = [...holdings.values()].reduce((sum, item) => sum + item, 0);
        const targetPerEtf = selectedCodes.length ? targetValue / selectedCodes.length : 0;
        const targetByCode = new Map(alignedSeries.map((series) => [
          series.definition.code,
          selectedCodes.includes(series.definition.code) ? targetPerEtf : 0,
        ]));
        const tradedAmount = alignedSeries.reduce((sum, series) => (
          sum + Math.abs((holdings.get(series.definition.code) ?? 0) - (targetByCode.get(series.definition.code) ?? 0))
        ), 0);
        const turnoverPercent = targetValue > 0 ? (tradedAmount / targetValue) * 100 : 0;
        const cost = tradedAmount * costRate;
        value = Math.max(0, value - cost);
        totalCost += cost;
        totalTurnoverPercent += turnoverPercent;
        holdings.clear();
        for (const [code, target] of targetByCode) {
          if (target > 0) holdings.set(code, target * (value / targetValue));
        }
        cashValue = selectedCodes.length ? 0 : value;
        const positionAfter = value > 0 ? (value - cashValue) / value : 0;
        if (tradedAmount > 0.01) {
          trades.push({
            date: currentBar.date,
            signalDate: allBars[signalIndex].date,
            action: 'rebalance',
            price: currentBar.close,
            positionBeforePercent: targetValue > 0 ? (investedBefore / targetValue) * 100 : 0,
            positionAfterPercent: positionAfter * 100,
            turnoverPercent,
            estimatedCost: round(cost),
            reason: riskOn
              ? `月末信号 ${allBars[signalIndex].date}：沪深300收盘 ${round(marketClose)}${marketSma === null ? '' : `，120日均线 ${round(marketSma)}`}；动量前${selectedCount} ${selectedCodes.join('、') || '无'}，次日收盘执行。`
              : marketSma === null || signal.ranking.length !== alignedSeries.length
                ? `月末信号 ${allBars[signalIndex].date}：预热或ETF历史覆盖不足，次日收盘保持现金。`
                : `月末信号 ${allBars[signalIndex].date}：沪深300收盘 ${round(marketClose)} 低于120日均线 ${round(marketSma)}，次日收盘转现金。`,
          });
        }
        rebalanceSnapshots.push({
          signalDate: allBars[signalIndex].date,
          executionDate: currentBar.date,
          riskOn,
          marketClose: round(marketClose),
          marketSma: round(marketSma ?? 0),
          selectedCodes,
        });
      }
    }
    value = cashValue + [...holdings.values()].reduce((sum, item) => sum + item, 0);
    points.push({
      date: allBars[index].date,
      value: isFirstPoint ? request.initialCapital : value,
      position: value > 0 ? (value - cashValue) / value : 0,
    });
  }

  const pool = rotationSeries.map((series) => ({
    code: series.definition.code,
    name: series.definition.name,
    sector: series.definition.sector,
    firstDate: series.bars[0]?.date ?? '',
    lastDate: series.bars.at(-1)?.date ?? '',
    observations: series.bars.length,
    sourceUrl: series.source.sourceUrl,
  }));
  const ranking = latestSignal?.ranking ?? [];
  const rotationAnalysis: RotationAnalysis = {
    model: 'industry_top2_6m_sma120',
    poolSelectionRule: '固定十行业 ETF；全部品种具备至少126个交易日历史后才开始回测；任一行情不足时保持现金。',
    momentumLookbackDays: lookback,
    marketSmaDays,
    selectedCount,
    latestSignalDate: latestSignal?.signalDate ?? null,
    latestExecutionDate: latestSignal?.executionDate ?? null,
    latestRiskOn: latestSignal?.riskOn ?? null,
    latestMarketClose: latestSignal?.marketClose ?? null,
    latestMarketSma: latestSignal?.marketSma ?? null,
    latestRanking: ranking,
    pool,
    recentRebalances: rebalanceSnapshots.slice(-12),
    rebalanceCount: rebalanceSnapshots.length,
    cashRebalanceCount: rebalanceSnapshots.filter((item) => !item.riskOn).length,
    warnings: [
      '沪深300 ETF（510300）作为“A股价格”代理；它不是十行业 ETF 池成员。',
      '有效区间从十只ETF全部具备126个交易日历史后开始，不使用不完整的早期行业池。',
      '月末收盘生成信号，下一交易日收盘执行；回测不模拟盘中成交、涨跌停或停牌排队。',
    ],
  };
  return { points, trades, totalCost, totalTurnoverPercent, rotationAnalysis };
}

function simulateSectorEqualWeight(
  bars: PriceBar[],
  rotationSeries: RotationSeriesInput[],
  initialCapital: number,
) {
  const aligned = rotationSeries.map((series) => alignSeriesCloses(bars, series.bars));
  const count = Math.max(1, rotationSeries.length);
  let assetValues = new Array(rotationSeries.length).fill(initialCapital / count);
  const values = [initialCapital];
  for (let index = 1; index < bars.length; index += 1) {
    assetValues = assetValues.map((assetValue, assetIndex) => {
      const closes = aligned[assetIndex];
      const previous = closes[index - 1];
      const current = closes[index];
      return assetValue * (previous !== null && current !== null && previous > 0 ? current / previous : 1);
    });
    const value = assetValues.reduce((sum, item) => sum + item, 0);
    if (bars[index].date.slice(0, 7) !== bars[index - 1].date.slice(0, 7)) {
      assetValues = new Array(rotationSeries.length).fill(value / count);
    }
    values.push(value);
  }
  return values;
}

function simulateStrategy(
  strategy: StrategyId,
  bars: PriceBar[],
  goldBars: PriceBar[],
  request: BacktestRequest,
  override?: { shortWindow: number; longWindow: number },
  rotationSeries?: RotationSeriesInput[],
) {
  if (strategy === 'buy_hold') return simulateBuyAndHold(bars, request);
  if (strategy === 'monthly_50_30_20') return simulateMonthlyAllocation(bars, goldBars, request);
  if (strategy === 'industry_top2_6m_sma120') {
    if (!rotationSeries?.length) throw new Error('十行业 ETF 行情未加载，轮动策略失败关闭');
    const reportStartIndex = bars.findIndex((bar) => bar.date >= request.startDate);
    let reportEndIndex = bars.length - 1;
    while (reportEndIndex >= 0 && bars[reportEndIndex].date > request.endDate) reportEndIndex -= 1;
    if (reportStartIndex < 0 || reportEndIndex <= reportStartIndex) throw new Error('轮动策略请求区间没有有效行情');
    return simulateIndustryRotation(bars, reportStartIndex, reportEndIndex, request, rotationSeries);
  }
  const defaults = STRATEGIES[strategy].parameters;
  return simulateSma(
    bars,
    request,
    override?.shortWindow ?? Number(defaults.shortWindow),
    override?.longWindow ?? Number(defaults.longWindow),
  );
}

function calculateMetrics(values: number[], cashDaily: number, dates: string[] = []): MetricSet {
  if (values.length < 2) {
    return {
      totalReturnPercent: 0,
      cagrPercent: 0,
      maxDrawdownPercent: 0,
      maxDrawdownDays: 0,
      maxDrawdownPeakDate: null,
      maxDrawdownTroughDate: null,
      volatilityPercent: 0,
      sharpe: 0,
      calmar: 0,
      bestDayPercent: 0,
      worstDayPercent: 0,
      positiveDayPercent: 0,
      tradingDays: 0,
    };
  }
  const returns = values.slice(1).map((value, index) => (value / values[index]) - 1);
  const totalReturn = (values.at(-1)! / values[0]) - 1;
  const years = returns.length / 252;
  const cagr = years > 0 && values[0] > 0 && values.at(-1)! > 0
    ? ((values.at(-1)! / values[0]) ** (1 / years)) - 1
    : 0;
  const volatility = standardDeviation(returns) * Math.sqrt(252);
  const excess = returns.map((value) => value - cashDaily);
  const excessAverage = excess.reduce((sum, value) => sum + value, 0) / excess.length;
  const dailyDeviation = standardDeviation(excess);
  const sharpe = dailyDeviation === 0 ? 0 : (excessAverage / dailyDeviation) * Math.sqrt(252);
  let peak = values[0];
  let peakIndex = 0;
  let maxDrawdown = 0;
  let maxDrawdownDays = 0;
  let maxDrawdownPeakDate: string | null = null;
  let maxDrawdownTroughDate: string | null = null;
  values.forEach((value, index) => {
    if (value >= peak) {
      peak = value;
      peakIndex = index;
    } else {
      const drawdown = (peak - value) / peak;
      if (drawdown > maxDrawdown) {
        maxDrawdown = drawdown;
        maxDrawdownPeakDate = dates[peakIndex] ?? null;
        maxDrawdownTroughDate = dates[index] ?? null;
      }
      maxDrawdownDays = Math.max(maxDrawdownDays, index - peakIndex);
    }
  });
  return {
    totalReturnPercent: round(totalReturn * 100),
    cagrPercent: round(cagr * 100),
    maxDrawdownPercent: round(maxDrawdown * 100),
    maxDrawdownDays,
    maxDrawdownPeakDate,
    maxDrawdownTroughDate,
    volatilityPercent: round(volatility * 100),
    sharpe: round(sharpe),
    calmar: maxDrawdown === 0 ? 0 : round(cagr / maxDrawdown),
    bestDayPercent: round(Math.max(...returns) * 100),
    worstDayPercent: round(Math.min(...returns) * 100),
    positiveDayPercent: round((returns.filter((value) => value > 0).length / returns.length) * 100),
    tradingDays: returns.length,
  };
}

function phaseMetrics(values: number[], splitIndex: number, cashDaily: number, dates: string[] = []): PhaseMetrics {
  return {
    full: calculateMetrics(values, cashDaily, dates),
    research: calculateMetrics(values.slice(0, splitIndex + 1), cashDaily, dates.slice(0, splitIndex + 1)),
    outOfSample: calculateMetrics(values.slice(splitIndex), cashDaily, dates.slice(splitIndex)),
  };
}

function sampleIndices(length: number, splitIndex: number, maximum = 650) {
  if (length <= maximum) return Array.from({ length }, (_, index) => index);
  const step = Math.ceil((length - 1) / (maximum - 1));
  const indices = new Set<number>([0, splitIndex, length - 1]);
  for (let index = 0; index < length; index += step) indices.add(index);
  return [...indices].sort((a, b) => a - b);
}

function sensitivityResults(
  request: BacktestRequest,
  bars: PriceBar[],
  goldBars: PriceBar[],
  splitIndex: number,
  cashDaily: number,
): SensitivityResult[] {
  const variants = request.strategy === 'sma_20_60'
    ? [[15, 50], [20, 60], [30, 90]]
    : request.strategy === 'sma_50_200'
      ? [[40, 160], [50, 200], [60, 240]]
      : [];
  return variants.map(([shortWindow, longWindow]) => {
    const simulation = simulateStrategy(request.strategy, bars, goldBars, request, { shortWindow, longWindow });
    const samplePoints = simulation.points.slice(splitIndex);
    const metrics = calculateMetrics(samplePoints.map((point) => point.value), cashDaily, samplePoints.map((point) => point.date));
    return {
      label: `${shortWindow} / ${longWindow} 日`,
      shortWindow,
      longWindow,
      outOfSampleCagrPercent: metrics.cagrPercent,
      outOfSampleReturnPercent: metrics.totalReturnPercent,
      outOfSampleMaxDrawdownPercent: metrics.maxDrawdownPercent,
      selected: Number(STRATEGIES[request.strategy].parameters.shortWindow) === shortWindow,
    };
  });
}

function windowMaxDrawdown(points: Array<{ date: string; value: number }>, start: string, end: string) {
  const slice = points.filter((point) => point.date >= start && point.date <= end);
  if (slice.length < 2) return null;
  let peak = slice[0].value;
  let maxDrawdown = 0;
  slice.forEach((point) => {
    peak = Math.max(peak, point.value);
    maxDrawdown = Math.max(maxDrawdown, peak > 0 ? (peak - point.value) / peak : 0);
  });
  return {
    maxDrawdownPercent: round(maxDrawdown * 100),
    start: slice[0].date,
    end: slice.at(-1)!.date,
    sampleDays: slice.length,
  };
}

function makeHistoricalCrisisTests(
  points: Array<{ date: string; value: number }>,
  endingValue: number,
): StressTestResult[] {
  const crises = [
    { name: '2015 股灾窗口', start: '2015-06-01', end: '2015-09-30' },
    { name: '2018 去杠杆窗口', start: '2018-01-01', end: '2018-12-31' },
    { name: '2020 流动性冲击', start: '2020-01-01', end: '2020-04-30' },
    { name: '2022 全球再定价', start: '2022-01-01', end: '2022-10-31' },
  ];
  return crises.map((crisis) => {
    const stats = windowMaxDrawdown(points, crisis.start, crisis.end);
    if (!stats) {
      return {
        name: crisis.name,
        kind: 'historical' as const,
        estimatedLossPercent: 0,
        estimatedLossAmount: 0,
        assumptions: `样本未覆盖 ${crisis.start} 至 ${crisis.end}，历史危机窗口不可计算。`,
        windowStart: crisis.start,
        windowEnd: crisis.end,
        covered: false,
      };
    }
    return {
      name: crisis.name,
      kind: 'historical' as const,
      estimatedLossPercent: stats.maxDrawdownPercent,
      estimatedLossAmount: round(endingValue * (stats.maxDrawdownPercent / 100)),
      assumptions: `策略净值在 ${stats.start} 至 ${stats.end}（${stats.sampleDays} 点）的最大回撤；按当前期末权益换算金额。`,
      windowStart: stats.start,
      windowEnd: stats.end,
      covered: true,
    };
  });
}

function makeStressTests(
  request: BacktestRequest,
  strategy: StrategyId,
  endingValue: number,
  lastPosition: number,
  points: Array<{ date: string; value: number }>,
): StressTestResult[] {
  const weights = strategy === 'monthly_50_30_20'
    ? { asset: 0.5, gold: 0.3 }
    : { asset: lastPosition, gold: 0 };
  const scenarios = [
    { name: '权益快速下跌', asset: -0.3, gold: 0.05, assumptions: '假设目标资产瞬间下跌 30%，黄金上涨 5%，现金不变。' },
    { name: '相关资产共同下跌', asset: -0.2, gold: -0.1, assumptions: '假设目标资产下跌 20%，黄金也下跌 10%，相关性在压力期上升。' },
    { name: '利率与流动性冲击', asset: -0.12, gold: -0.08, assumptions: `假设目标资产下跌 12%、黄金下跌 8%，另计 ${request.slippageBps * 3} bp 压力滑点。` },
  ];
  const hypothetical = scenarios.map((scenario, index) => {
    const friction = index === 2 ? (request.slippageBps * 3) / 10_000 : 0;
    const impact = (weights.asset * scenario.asset) + (weights.gold * scenario.gold) - friction;
    return {
      name: scenario.name,
      kind: 'hypothetical' as const,
      estimatedLossPercent: round(Math.max(0, -impact * 100)),
      estimatedLossAmount: round(Math.max(0, -impact * endingValue)),
      assumptions: scenario.assumptions,
      covered: true,
    };
  });
  return [...hypothetical, ...makeHistoricalCrisisTests(points, endingValue)];
}

function buildCommittee(
  strategyMetrics: PhaseMetrics,
  assetBenchmark: BenchmarkResult,
  goldBenchmark: BenchmarkResult,
  execution: BacktestResult['execution'],
  sensitivity: SensitivityResult[],
  initialCapital: number,
): CommitteeView[] {
  const oos = strategyMetrics.outOfSample;
  const versusAsset = oos.cagrPercent - assetBenchmark.metrics.outOfSample.cagrPercent;
  const versusGold = oos.cagrPercent - goldBenchmark.metrics.outOfSample.cagrPercent;
  const dispersion = sensitivity.length
    ? Math.max(...sensitivity.map((item) => item.outOfSampleCagrPercent)) - Math.min(...sensitivity.map((item) => item.outOfSampleCagrPercent))
    : 0;
  return [
    {
      role: '宏观研究员',
      stance: 'neutral',
      conclusion: '本轮不能给出宏观方向结论',
      evidence: '当前只接入价格与成交数据，尚未接入利率、通胀、盈利和政策事件；不能用价格曲线冒充宏观证据。',
    },
    {
      role: '量化研究员',
      stance: oos.sharpe > 0.5 ? 'support' : 'challenge',
      conclusion: `样本外年化 ${oos.cagrPercent}%，Sharpe ${oos.sharpe}`,
      evidence: `相对标的简单持有年化差 ${round(versusAsset)} 个百分点，相对黄金差 ${round(versusGold)} 个百分点。`,
    },
    {
      role: '风险官',
      stance: oos.maxDrawdownPercent <= 20 ? 'support' : 'challenge',
      conclusion: `样本外最大回撤 ${oos.maxDrawdownPercent}%`,
      evidence: `最长水下期约 ${oos.maxDrawdownDays} 个交易日；最差单日 ${oos.worstDayPercent}%。`,
    },
    {
      role: '交易员',
      stance: execution.estimatedTotalCost <= 0.01 * initialCapital ? 'support' : 'challenge',
      conclusion: `${execution.tradeCount} 次执行，累计换手 ${round(execution.totalTurnoverPercent)}%`,
      evidence: `已按每次 ${execution.feeBps} bp 手续费和 ${execution.slippageBps} bp 滑点扣减，估算成本 ¥${round(execution.estimatedTotalCost)}。`,
    },
    {
      role: '反方审计员',
      stance: 'challenge',
      conclusion: sensitivity.length ? `邻近参数样本外年化跨度 ${round(dispersion)} 个百分点` : '单一历史区间仍不足以证明未来有效',
      evidence: sensitivity.length
        ? '邻近参数只用于稳定性检查，没有从中挑选最好结果；仍需跨市场和滚动窗口验证。'
        : '没有参数搜索不等于没有选择偏差，标的与起止日期本身也可能被事后选择。',
    },
  ];
}

function phaseBenchmark(
  id: BenchmarkResult['id'],
  label: string,
  values: number[],
  splitIndex: number,
  cashDaily: number,
  dates: string[],
): BenchmarkResult {
  return { id, label, metrics: phaseMetrics(values, splitIndex, cashDaily, dates) };
}

export function runBacktestEngine(input: EngineInput): BacktestResult {
  const { request, assetBars, goldBars, assetSource, goldSource, rotationSeries } = input;
  const isRotation = request.strategy === 'industry_top2_6m_sma120';
  if (isRotation && rotationSeries?.length !== 10) throw new Error('十行业 ETF 行情没有完整加载，轮动策略失败关闭');
  const eligibleStartDate = isRotation && rotationSeries
    ? rotationEligibilityStart(assetBars, request.startDate, rotationSeries)
    : request.startDate;
  if (!eligibleStartDate) throw new Error('请求区间内十行业 ETF 没有同时满足126个交易日历史，无法进行完整行业池回测');
  const reportBars = assetBars.filter((bar) => bar.date >= eligibleStartDate && bar.date <= request.endDate);
  if (reportBars.length < 260 || goldBars.length < 2) throw new Error('有效回测区间至少需要约一年的交易数据');
  const simulationRequest = isRotation ? { ...request, startDate: eligibleStartDate } : request;
  const cashDaily = ((1 + request.cashYieldPercent / 100) ** (1 / 252)) - 1;
  const simulation = simulateStrategy(
    request.strategy,
    isRotation ? assetBars : reportBars,
    goldBars,
    simulationRequest,
    undefined,
    rotationSeries,
  );
  const splitIndex = Math.min(reportBars.length - 126, Math.max(180, Math.floor((reportBars.length - 1) * 0.7)));
  const values = simulation.points.map((point) => point.value);
  const dates = reportBars.map((bar) => bar.date);
  const strategyMetrics = phaseMetrics(values, splitIndex, cashDaily, dates);
  const goldCloses = alignGoldCloses(reportBars, goldBars);
  const assetBenchmarkValues = reportBars.map((bar) => request.initialCapital * (bar.close / reportBars[0].close));
  const goldBenchmarkValues = goldCloses.map((close) => request.initialCapital * (close / goldCloses[0]));
  const cashBenchmarkValues = reportBars.map((_, index) => request.initialCapital * ((1 + cashDaily) ** index));
  const benchmarks: BenchmarkResult[] = [
    phaseBenchmark('asset', `${ASSET_CATALOG[request.symbol].name}买入并持有（未扣成本）`, assetBenchmarkValues, splitIndex, cashDaily, dates),
    phaseBenchmark('gold', '黄金 ETF 买入并持有（未扣成本）', goldBenchmarkValues, splitIndex, cashDaily, dates),
    phaseBenchmark('cash', `现金基准（年化 ${request.cashYieldPercent}%）`, cashBenchmarkValues, splitIndex, cashDaily, dates),
  ];
  let sectorEqualWeightValues: number[] | undefined;
  if (isRotation && rotationSeries) {
    sectorEqualWeightValues = simulateSectorEqualWeight(reportBars, rotationSeries, request.initialCapital);
    benchmarks.push(phaseBenchmark(
      'sector_equal_weight',
      '十行业 ETF 等权月度再平衡（未扣成本）',
      sectorEqualWeightValues,
      splitIndex,
      cashDaily,
      dates,
    ));
  }
  const assetBenchmark = benchmarks[0];
  const goldBenchmark = benchmarks[1];
  const cashBenchmark = benchmarks[2];
  const oos = strategyMetrics.outOfSample;
  const versusAsset = round(oos.cagrPercent - assetBenchmark.metrics.outOfSample.cagrPercent);
  const versusGold = round(oos.cagrPercent - goldBenchmark.metrics.outOfSample.cagrPercent);
  const versusCash = round(oos.cagrPercent - cashBenchmark.metrics.outOfSample.cagrPercent);
  const bestSimple = [...benchmarks].sort((a, b) => b.metrics.outOfSample.cagrPercent - a.metrics.outOfSample.cagrPercent)[0];
  const sensitivity = sensitivityResults(request, reportBars, goldBars, splitIndex, cashDaily);
  const sensitivityDispersion = sensitivity.length
    ? Math.max(...sensitivity.map((item) => item.outOfSampleCagrPercent)) - Math.min(...sensitivity.map((item) => item.outOfSampleCagrPercent))
    : 0;
  const sensitivityPositive = sensitivity.filter((item) => item.outOfSampleCagrPercent > request.cashYieldPercent).length;
  const stableNeighborhood = !sensitivity.length || (sensitivityDispersion <= 15 && sensitivityPositive >= 2);
  const execution: BacktestResult['execution'] = {
    signalRule: request.strategy.startsWith('sma')
      ? '只使用信号日前已经收盘的数据计算均线。'
      : isRotation
        ? '每月最后一个交易日收盘后，用过去126个交易日收益排名；沪深300收盘低于120日均线时目标仓位为零。'
      : request.strategy === 'monthly_50_30_20'
        ? '使用预先固定的月度日历与目标权重，不按未来收益改变权重。'
        : '期初一次性买入，不使用择时信号。',
    executionRule: request.strategy.startsWith('sma')
      ? 'T-1 收盘生成信号，T 日收盘执行，仓位从下一交易日开始承担收益。'
      : isRotation
        ? '月末收盘生成信号，下月首个交易日收盘等权换入前2名；当日扣除双边换手摩擦。'
      : request.strategy === 'monthly_50_30_20'
        ? '每月首个交易日收盘再平衡，并在当日扣除交易摩擦。'
        : '期初收盘建仓并扣除交易摩擦。',
    feeBps: request.feeBps,
    slippageBps: request.slippageBps,
    tradeCount: simulation.trades.length,
    totalTurnoverPercent: round(simulation.totalTurnoverPercent),
    estimatedTotalCost: round(simulation.totalCost),
  };

  let honestConclusion: string;
  if (versusAsset <= 0 && versusGold <= 0) {
    honestConclusion = `样本外同时跑输标的简单持有和黄金：相差 ${Math.abs(versusAsset)} 与 ${Math.abs(versusGold)} 个年化百分点。复杂策略没有证明增量价值。`;
  } else if (versusGold <= 0) {
    honestConclusion = `样本外跑输黄金 ${Math.abs(versusGold)} 个年化百分点。即使风险可能不同，也不能把它包装成“优于黄金”。`;
  } else if (versusAsset <= 0) {
    honestConclusion = `样本外跑输标的简单持有 ${Math.abs(versusAsset)} 个年化百分点，择时或配置的复杂度暂未得到回报。`;
  } else {
    honestConclusion = `样本外暂时跑赢标的简单持有 ${versusAsset} 个年化百分点、跑赢黄金 ${versusGold} 个百分点；单一历史区间仍不能证明未来可复制。`;
  }
  const sectorEqualWeight = benchmarks.find((benchmark) => benchmark.id === 'sector_equal_weight');
  if (sectorEqualWeight) {
    const gap = round(oos.cagrPercent - sectorEqualWeight.metrics.outOfSample.cagrPercent);
    honestConclusion = gap > 0
      ? `样本外年化暂时跑赢十行业等权基准 ${gap} 个百分点；月末轮动仍需滚动窗口、成本和ETF池选择偏差复核。`
      : `样本外年化跑输十行业等权基准 ${Math.abs(gap)} 个百分点；这套月末轮动没有证明复杂度带来增量价值。`;
  }

  const assetDefinition = ASSET_CATALOG[request.symbol];
  const isCrossBorderQdii = request.symbol.endsWith('_QDII');
  const isNonTradableIndex = assetDefinition.assetType === 'index';
  const validation: ValidationCheck[] = [
    {
      name: '未来数据隔离',
      status: 'pass',
      detail: execution.executionRule,
    },
    {
      name: '样本外考试',
      status: 'pass',
      detail: `前 ${splitIndex + 1} 个交易日为研究期，最后 ${reportBars.length - splitIndex} 个交易日单独作为样本外期。`,
    },
    {
      name: '自动调参',
      status: 'pass',
      detail: '未运行收益最大化搜索；策略参数在回测前固定。',
    },
    {
      name: '交易摩擦',
      status: request.feeBps + request.slippageBps > 0 ? 'pass' : 'warning',
      detail: request.feeBps + request.slippageBps > 0
        ? `每次换手计入 ${request.feeBps} bp 手续费和 ${request.slippageBps} bp 滑点。`
        : '当前成本设为零，会高估可实现收益。',
    },
    {
      name: '参数邻域稳定性',
      status: stableNeighborhood ? 'pass' : 'warning',
      detail: sensitivity.length
        ? `邻近参数样本外年化跨度 ${round(sensitivityDispersion)} 个百分点，${sensitivityPositive}/3 组跑赢现金基准。`
        : '该策略没有连续可调参数；仍需检查起止日期和标的选择偏差。',
    },
    {
      name: '跨市场验证',
      status: 'warning',
      detail: '本次只验证一个目标市场；未通过多个国家、资产和滚动窗口的独立复现。',
    },
    {
      name: '数据来源',
      status: assetSource.provider === 'eastmoney'
        && goldSource.provider === 'eastmoney'
        && (!isRotation || rotationSeries?.every((series) => series.source.provider === 'eastmoney'))
        ? 'pass'
        : 'warning',
      detail: isRotation
        ? `市场风控来自${assetSource.providerLabel}，十行业 ETF 行情逐只记录来源与抓取时点。`
        : `目标资产来自${assetSource.providerLabel}，黄金来自${goldSource.providerLabel}；结果记录了抓取时点。`,
    },
    ...(isRotation ? [{
      name: '轮动池完整性',
      status: rotationSeries?.length === 10 ? 'pass' as const : 'fail' as const,
      detail: `固定十行业池已加载 ${rotationSeries?.length ?? 0}/10 只；任一行情缺失时整次回测失败关闭。`,
    }] : []),
    ...(isCrossBorderQdii ? [{
      name: 'QDII 逐时 IOPV / 溢价门禁',
      status: 'fail' as const,
      detail: '没有可核验的逐时 IOPV；本次通用日线回测不能证明买入价格低于冻结的2%溢价门槛。',
    }] : []),
    ...(isNonTradableIndex ? [{
      name: '指数可交易性',
      status: 'warning' as const,
      detail: `${assetDefinition.name}是指数点位，不是可直接买入的证券；本结果只诊断百分比收益和回撤。`,
    }] : []),
  ];

  const oosValuesForRisk = values.slice(splitIndex);
  const oosDatesForRisk = dates.slice(splitIndex);
  const oosAssetValuesForRisk = assetBenchmarkValues.slice(splitIndex);
  const riskAnalytics = analyzeRisk({
    values: oosValuesForRisk.length >= 30 ? oosValuesForRisk : values,
    dates: oosValuesForRisk.length >= 30 ? oosDatesForRisk : dates,
    cashDaily,
    assetValues: oosValuesForRisk.length >= 30 ? oosAssetValuesForRisk : assetBenchmarkValues,
    scope: oosValuesForRisk.length >= 30 ? 'out_of_sample' : 'full',
  });
  const walkForward = buildWalkForwardReport({
    dates,
    strategyValues: values,
    assetValues: assetBenchmarkValues,
    cashDaily,
  });
  const purgedValidation = buildPurgedValidationReport({
    dates,
    strategyValues: values,
    cashDaily,
  });
  const marketRegime = classifyMarketRegime(reportBars);
  const regimeConditional = buildRegimeConditionalReport({
    bars: reportBars,
    strategyValues: values,
    cashDaily,
  });
  if (walkForward.foldCount > 0) {
    validation.push({
      name: 'Walk-forward 滚动考试',
      status: walkForward.passRatePercent >= 50 ? 'pass' : walkForward.passRatePercent > 0 ? 'warning' : 'fail',
      detail: walkForward.summary,
    });
  } else {
    validation.push({
      name: 'Walk-forward 滚动考试',
      status: 'warning',
      detail: walkForward.summary,
    });
  }
  validation.push({
    name: '机构风险指标',
    status: riskAnalytics.historicalCvar95Percent <= -4 ? 'warning' : 'pass',
    detail: riskAnalytics.summary,
  });
  validation.push({
    name: '市场状态识别',
    status: marketRegime.label === 'risk_off' || marketRegime.label === 'high_vol_chop' ? 'warning' : 'pass',
    detail: `${marketRegime.title}（置信 ${marketRegime.confidencePercent}%）：${marketRegime.detail}`,
  });
  validation.push({
    name: '净化交叉验证（purge/embargo）',
    status: purgedValidation.foldCount === 0
      ? 'warning'
      : purgedValidation.passRatePercent >= 50
        ? 'pass'
        : purgedValidation.passRatePercent > 0
          ? 'warning'
          : 'fail',
    detail: purgedValidation.summary,
  });

  const isComplex = request.strategy !== 'buy_hold';
  const failsComplexityTest = isComplex && versusAsset <= 0;
  const failsCash = versusCash <= 0;
  const failsWalkForward = walkForward.foldCount >= 2 && walkForward.passRatePercent < 34;
  let verdict = failsComplexityTest || failsCash
    ? {
        level: 'reject' as const,
        title: '没有足够证据支持使用真钱',
        detail: failsComplexityTest
          ? '样本外没有跑赢更简单的标的持有方案；保留研究记录，但不应因为历史曲线好看而部署。'
          : '样本外没有跑赢现金基准，当前风险承担没有获得足够补偿。',
        realMoneyAllowed: false as const,
      }
    : versusGold <= 0 || !stableNeighborhood || failsWalkForward
      ? {
          level: 'insufficient' as const,
          title: '仅适合继续模拟观察',
          detail: failsWalkForward
            ? `Walk-forward 通过率仅 ${walkForward.passRatePercent}%；单一尾部样本外窗口不足以支撑部署。`
            : versusGold <= 0
            ? '样本外仍落后黄金基准；需要滚动窗口、跨市场和更长时间验证。'
            : '参数邻域不稳定，结果可能依赖偶然的参数选择。',
          realMoneyAllowed: false as const,
        }
      : {
          level: 'observe' as const,
          title: '通过本轮门槛，但仍只允许模拟',
          detail: '本轮样本外、成本和邻域检查未发现明显否决项；仍未完成多市场复现、容量与实盘成交验证。',
          realMoneyAllowed: false as const,
        };
  if (isCrossBorderQdii) {
    verdict = {
      level: 'reject',
      title: 'QDII 溢价门禁未通过，只能作为价格诊断',
      detail: '逐时 IOPV 缺失，不能验证2%买入门槛；请在当前结果的数据边界和验证门禁中查看失败原因。',
      realMoneyAllowed: false,
    };
  }

  const indices = sampleIndices(reportBars.length, splitIndex);
  let runningPeak = simulation.points[0].value;
  const fullCurve: EquityPoint[] = simulation.points.map((point, index) => {
    runningPeak = Math.max(runningPeak, point.value);
    return {
      date: point.date,
      strategyValue: round(point.value),
      assetBenchmarkValue: round(assetBenchmarkValues[index]),
      goldBenchmarkValue: round(goldBenchmarkValues[index]),
      cashBenchmarkValue: round(cashBenchmarkValues[index]),
      ...(sectorEqualWeightValues ? { sectorEqualWeightValue: round(sectorEqualWeightValues[index]) } : {}),
      positionPercent: round(point.position * 100, 1),
      drawdownPercent: round(((point.value / runningPeak) - 1) * 100),
      phase: index < splitIndex ? 'research' : 'out_of_sample',
    };
  });
  // Keep complete daily prices so the client can build honest short and long windows.
  const priceSeries = reportBars.map((bar) => ({
    date: bar.date,
    open: round(bar.open),
    high: round(bar.high),
    low: round(bar.low),
    close: round(bar.close),
    volume: round(bar.volume),
  }));
  const factorAnalysis = analyzeFactors(reportBars, fullCurve, request, execution.estimatedTotalCost);
  const performanceAttribution = buildPerformanceAttribution({
    strategyValues: oosValuesForRisk.length >= 30 ? oosValuesForRisk : values,
    assetValues: oosValuesForRisk.length >= 30 ? oosAssetValuesForRisk : assetBenchmarkValues,
    averageInvestedPercent: factorAnalysis.decomposition.averageInvestedPercent,
    costPercent: factorAnalysis.decomposition.estimatedCostPercent,
    scope: oosValuesForRisk.length >= 30 ? 'out_of_sample' : 'full',
  });
  const nestedValidation = buildNestedValidationScorecard({
    walkForwardPassRatePercent: walkForward.passRatePercent,
    purgedPassRatePercent: purgedValidation.passRatePercent,
    sensitivityStable: stableNeighborhood,
    validation,
  });
  const drawdownContribution = buildDrawdownContribution({
    strategyValues: oosValuesForRisk.length >= 30 ? oosValuesForRisk : values,
    assetValues: oosValuesForRisk.length >= 30 ? oosAssetValuesForRisk : assetBenchmarkValues,
    dates: oosValuesForRisk.length >= 30 ? oosDatesForRisk : dates,
    averageInvestedPercent: factorAnalysis.decomposition.averageInvestedPercent,
  });
  // Lightweight capacity proxy: last 60 bars close*volume vs initial capital.
  const recentBars = reportBars.slice(-60);
  const avgAmount = recentBars.length
    ? recentBars.reduce((sum, bar) => sum + (bar.amount ?? bar.close * bar.volume), 0) / recentBars.length
    : 0;
  const capacityShare = avgAmount > 0 ? (request.initialCapital / avgAmount) * 100 : null;
  const crisisCoverageCount = makeHistoricalCrisisTests(simulation.points, simulation.points.at(-1)!.value)
    .filter((item) => item.covered).length;
  // Signal score approximation from nested/WF/purged for readiness gate.
  const signalScoreApprox = Math.round(
    nestedValidation.overallScore * 0.6
    + walkForward.passRatePercent * 0.25
    + purgedValidation.passRatePercent * 0.15,
  );
  const researchReadiness = buildResearchReadinessGate({
    nestedScore: nestedValidation.overallScore,
    signalScore: signalScoreApprox,
    capacitySharePercent: capacityShare,
    crisisCoverageCount,
    crisisTotal: 4,
    verdictLevel: verdict.level,
    realMoneyAllowed: false,
  });
  validation.push({
    name: '嵌套验证评分',
    status: nestedValidation.overallScore >= 70 ? 'pass' : nestedValidation.overallScore >= 45 ? 'warning' : 'fail',
    detail: nestedValidation.summary,
  });
  validation.push({
    name: '收益归因分解',
    status: 'pass',
    detail: performanceAttribution.summary,
  });
  validation.push({
    name: '体制条件绩效',
    status: regimeConditional.buckets.length ? 'pass' : 'warning',
    detail: regimeConditional.summary,
  });
  validation.push({
    name: '回撤贡献分解',
    status: 'pass',
    detail: drawdownContribution.summary,
  });
  validation.push({
    name: '研究就绪门禁',
    status: researchReadiness.readyForSimulationOnly ? 'pass' : researchReadiness.score >= 40 ? 'warning' : 'fail',
    detail: researchReadiness.summary,
  });
  const endingValue = simulation.points.at(-1)!.value;
  const committee = buildCommittee(strategyMetrics, assetBenchmark, goldBenchmark, execution, sensitivity, request.initialCapital);
  committee.push({
    role: '决策主席',
    stance: verdict.level === 'observe' ? 'support' : 'challenge',
    conclusion: verdict.title,
    evidence: honestConclusion,
  });
  const generatedAt = new Date().toISOString();
  const data: BacktestResult['data'] = {
    requestedStartDate: request.startDate,
    requestedEndDate: request.endDate,
    actualStartDate: reportBars[0].date,
    actualEndDate: reportBars.at(-1)!.date,
    tradingDays: reportBars.length,
    splitDate: reportBars[splitIndex].date,
    researchDays: splitIndex + 1,
    outOfSampleDays: reportBars.length - splitIndex,
    primary: assetSource,
    goldBenchmark: goldSource,
    qualityWarnings: [
      ...(assetSource.provider === 'yahoo' ? ['目标资产使用了故障回退数据源。'] : []),
      ...(goldSource.provider === 'yahoo' ? ['黄金基准使用了故障回退数据源。'] : []),
      ...(assetSource.provider === 'snapshot' ? ['目标资产使用带校验的历史快照，最新日期可能早于今天。'] : []),
      ...(goldSource.provider === 'snapshot' ? ['黄金基准使用带校验的历史快照，最新日期可能早于今天。'] : []),
      '当前使用指数或 ETF 自身价格，不能据此验证成份股选择中的生存偏差。',
      '日线回测无法还原盘中排队、涨跌停和部分成交。',
      ...(isRotation ? [
        `十行业池完整历史从 ${eligibleStartDate} 开始，早于该日的不完整池未计入回测。`,
        '行业 ETF 池按今天仍可识别的代表产品固定，存在基金载体选择与存续偏差。',
        '十行业只是可交易行业代理，不等同于对全部A股公司做无遗漏的行业划分。',
      ] : []),
      ...(isCrossBorderQdii ? ['跨境QDII缺少逐时IOPV；本结果不含真实溢价门禁，只能作纯价格诊断。'] : []),
      ...(isNonTradableIndex ? [`${assetDefinition.name}是不可直接交易的指数点位；未换算成港币或美元账户的实际成交结果。`] : []),
    ],
  };
  const comparison: BacktestResult['comparison'] = {
    versusAssetOosCagrPercent: versusAsset,
    versusGoldOosCagrPercent: versusGold,
    versusCashOosCagrPercent: versusCash,
    bestSimpleBenchmark: bestSimple.label,
    honestConclusion,
  };
  const researchWorkflow = buildResearchWorkflow({ metrics: strategyMetrics, comparison, execution, validation, factorAnalysis, verdict, data, generatedAt });

  return {
    runId: randomUUID(),
    generatedAt,
    request,
    asset: assetDefinition,
    strategy: { id: request.strategy, ...STRATEGIES[request.strategy] },
    data,
    metrics: strategyMetrics,
    benchmarks,
    comparison,
    execution,
    curve: indices.map((index) => fullCurve[index]),
    priceSeries,
    rotationAnalysis: simulation.rotationAnalysis,
    factorAnalysis,
    researchWorkflow,
    riskAnalytics,
    walkForward,
    purgedValidation,
    performanceAttribution,
    nestedValidation,
    regimeConditional,
    drawdownContribution,
    researchReadiness,
    marketRegime,
    trades: simulation.trades.slice(-300),
    sensitivity,
    validation,
    committee,
    stressTests: makeStressTests(
      request,
      request.strategy,
      endingValue,
      simulation.points.at(-1)!.position,
      simulation.points,
    ),
    verdict,
    methodology: [
      '所有收益使用复权日线收盘价计算；ETF 使用前复权，指数使用指数点位。',
      '研究期与样本外期按时间顺序 70% / 30% 划分，不随机打乱时间序列。',
      execution.signalRule,
      execution.executionRule,
      '策略净值扣除用户填写的手续费与滑点；基准保留为未扣成本的公开参考，避免把基准做弱。',
      '参数邻域只用于稳定性审计，系统不会从邻域结果中自动挑选收益最高的一组。',
      'Walk-forward 使用扩展训练窗 + 固定测试窗；不在测试窗内重选参数。',
      '净化交叉验证在训练结束与测试开始之间加入 purge/embargo，降低标签重叠泄漏。',
      '嵌套验证评分综合 walk-forward、净化验证、门禁通过率与参数邻域稳定性。',
      '收益归因分解市场暴露、择时/主动与成本拖累，属于解释层而非因果证明。',
      '机构风险指标基于样本外净值路径：历史 VaR/CVaR、Sortino、β、滚动 Sharpe、水下时间、蒙特卡洛 bootstrap。',
      '历史危机窗口使用策略净值路径在固定日历区间内的最大回撤；样本未覆盖时标记为未覆盖。',
      '回撤贡献把最大回撤分解为市场暴露贡献与主动残差，属于解释层。',
      '研究就绪门禁综合嵌套验证、信号质量、容量与危机覆盖，只决定能否继续模拟。',
      '市场状态由价格相对均线与波动结构规则识别，不构成买卖信号。',
      ...(isRotation ? [
        '六个月动量固定为126个交易日；每月只在月末计算一次，前两名按50%/50%目标权重持有。',
        '沪深300 ETF 收盘低于120日简单移动平均线时，下月首个交易日收盘转为现金。',
        '请求开始日前的行情仅用于126日动量和120日均线预热，不计入策略收益。',
      ] : []),
      ...(isCrossBorderQdii ? ['跨境QDII严格买入门禁需要逐时IOPV；缺失时系统 fail-closed，不把收盘价/净值差当作精确溢价。'] : []),
      ...(isNonTradableIndex ? ['指数回测只计算点位百分比路径；不包含可交易产品的跟踪误差、汇率、管理费、溢价和真实成交。'] : []),
    ],
    disclosures: [
      '历史表现不代表未来收益，本结果不构成投资建议。',
      '公开免费行情可能延迟、修订或中断；商业使用前必须取得适当的数据授权。',
      '本系统当前只允许研究和虚拟模拟，真实交易默认关闭。',
      '个人研究默认私有；只有经过单独、明确确认的只读报告才能分享。',
    ],
  };
}
