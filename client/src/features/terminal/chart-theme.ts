import type { BacktestResult, MarketChartPoint } from '@shared/market-research.interface';
import type { MarketPriceRange, MarketReferenceLevels } from '@client/src/features/research-workspace/price-range';

export const chartColors = {
  bg: 'transparent',
  text: '#9a9a9a',
  axis: '#333',
  split: '#1f1f1f',
  cross: '#666',
  tooltipBg: '#141414',
  tooltipBorder: '#333',
  tooltipText: '#e8e8e8',
  up: '#00c853',
  down: '#ff5252',
  accent: '#ff6b00',
  amber: '#ffb300',
  strategy: '#ff6b00',
  asset: '#42a5f5',
  gold: '#ffb300',
  cash: '#78909c',
  sector: '#ab47bc',
  volumeUp: 'rgba(0, 200, 83, 0.45)',
  volumeDown: 'rgba(255, 82, 82, 0.45)',
} as const;

export type EquityChartView = 'wealth' | 'relative' | 'drawdown';
export type EquitySeriesId = 'strategy' | 'asset' | 'gold' | 'cash' | 'sector';
export type MarketChartView = 'candle' | 'returns' | 'volume';

export const equitySeriesMeta: Array<{ id: EquitySeriesId; name: string; color: string }> = [
  { id: 'strategy', name: '策略', color: chartColors.strategy },
  { id: 'asset', name: '标的持有', color: chartColors.asset },
  { id: 'gold', name: '黄金', color: chartColors.gold },
  { id: 'cash', name: '现金', color: chartColors.cash },
  { id: 'sector', name: '十行业等权', color: chartColors.sector },
];

function compactCurrency(value: number) {
  if (Math.abs(value) >= 100_000_000) return `¥${(value / 100_000_000).toFixed(2)}亿`;
  if (Math.abs(value) >= 10_000) return `¥${(value / 10_000).toFixed(1)}万`;
  return `¥${value.toFixed(0)}`;
}

const baseTooltip = {
  backgroundColor: chartColors.tooltipBg,
  borderColor: chartColors.tooltipBorder,
  textStyle: { color: chartColors.tooltipText, fontSize: 11, fontFamily: 'JetBrains Mono, SF Mono, Consolas, monospace' },
  extraCssText: 'border-radius:4px;box-shadow:0 4px 16px rgba(0,0,0,.45);padding:8px 12px;',
};

const baseAxisLabel = {
  color: chartColors.text,
  fontSize: 10,
  fontFamily: 'JetBrains Mono, SF Mono, Consolas, monospace',
};

export function buildEquityOption(
  result: BacktestResult,
  view: EquityChartView,
  visible: Record<EquitySeriesId, boolean>,
  compact = false,
) {
  const seriesMeta = result.benchmarks.some((benchmark) => benchmark.id === 'sector_equal_weight')
    ? equitySeriesMeta
    : equitySeriesMeta.filter((item) => item.id !== 'sector');

  const raw: Record<EquitySeriesId, number[]> = {
    strategy: result.curve.map((point) => point.strategyValue),
    asset: result.curve.map((point) => point.assetBenchmarkValue),
    gold: result.curve.map((point) => point.goldBenchmarkValue),
    cash: result.curve.map((point) => point.cashBenchmarkValue),
    sector: result.curve.map((point) => point.sectorEqualWeightValue ?? point.assetBenchmarkValue),
  };

  const drawdown = (values: number[]) => {
    let peak = values[0] ?? 1;
    return values.map((value) => {
      peak = Math.max(peak, value);
      return peak === 0 ? 0 : (value / peak - 1) * 100;
    });
  };

  const values: Record<EquitySeriesId, number[]> = view === 'wealth'
    ? raw
    : view === 'relative'
      ? {
          strategy: raw.strategy.map((value, index) => (value / raw.asset[index] - 1) * 100),
          asset: raw.asset.map(() => 0),
          gold: raw.gold.map((value, index) => (value / raw.asset[index] - 1) * 100),
          cash: raw.cash.map((value, index) => (value / raw.asset[index] - 1) * 100),
          sector: raw.sector.map((value, index) => (value / raw.asset[index] - 1) * 100),
        }
      : {
          strategy: drawdown(raw.strategy),
          asset: drawdown(raw.asset),
          gold: drawdown(raw.gold),
          cash: drawdown(raw.cash),
          sector: drawdown(raw.sector),
        };

  const names = Object.fromEntries(seriesMeta.map((item) => [item.id, item.name])) as Record<EquitySeriesId, string>;
  const displayValue = (value: number) => (view === 'wealth' ? compactCurrency(value) : `${value > 0 ? '+' : ''}${value.toFixed(2)}%`);

  return {
    animation: false,
    backgroundColor: chartColors.bg,
    color: seriesMeta.map((item) => item.color),
    grid: { left: compact ? 12 : 18, right: 14, top: 36, bottom: 28, containLabel: true },
    legend: {
      top: 2,
      right: 2,
      textStyle: { color: chartColors.text, fontSize: 10 },
      itemWidth: 14,
      itemHeight: 8,
      data: seriesMeta.map((item) => item.name),
      selected: Object.fromEntries(seriesMeta.map((item) => [item.name, visible[item.id]])),
    },
    tooltip: {
      trigger: 'axis',
      confine: true,
      ...baseTooltip,
      formatter: (params: Array<{ axisValue: string; marker: string; seriesName: string; value: number }>) => {
        const point = result.curve.find((item) => item.date === params[0]?.axisValue);
        const lines = params.map((item) => `${item.marker}${item.seriesName}：${displayValue(item.value)}`);
        if (point) lines.push(`仓位：${point.positionPercent}% · ${point.phase === 'research' ? '研究期' : '样本外'}`);
        return [`<b>${params[0]?.axisValue ?? ''}</b>`, ...lines].join('<br/>');
      },
    },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: result.curve.map((point) => point.date),
      axisLine: { lineStyle: { color: chartColors.axis } },
      axisTick: { show: false },
      axisLabel: { ...baseAxisLabel, hideOverlap: true, interval: 'auto', margin: 10 },
    },
    yAxis: {
      type: 'value',
      scale: view !== 'drawdown',
      max: view === 'drawdown' ? 0 : undefined,
      splitLine: { lineStyle: { color: chartColors.split } },
      axisLabel: { ...baseAxisLabel, formatter: (value: number) => displayValue(value) },
    },
    series: seriesMeta.map((item) => ({
      name: names[item.id],
      type: 'line',
      data: values[item.id],
      showSymbol: false,
      lineStyle: { width: item.id === 'strategy' ? 2.4 : 1.4, type: item.id === 'cash' ? 'dashed' : 'solid' },
      areaStyle: item.id === 'strategy' && view !== 'relative'
        ? { color: 'rgba(255, 107, 0, 0.08)' }
        : undefined,
      markLine: item.id === 'strategy'
        ? {
            symbol: 'none',
            label: { color: chartColors.amber, formatter: '样本外', position: 'insideEndTop', fontSize: 10 },
            lineStyle: { color: chartColors.amber, type: 'dashed', width: 1 },
            data: [{ xAxis: result.data.splitDate }],
          }
        : undefined,
    })),
  };
}

export function buildCandlestickOption(
  series: MarketChartPoint[],
  range: MarketPriceRange,
  view: MarketChartView,
  referenceLevels: MarketReferenceLevels | null,
  showReferences: boolean,
) {
  const categories = series.map((point) => point.date);
  const base = series[0]?.close ?? 1;
  const formatDate = (value: string) => (
    range === 'all' || range === '10y' || range === '5y'
      ? value.slice(0, 7)
      : value.slice(5).replace('-', '/')
  );

  const commonAxis = {
    type: 'category' as const,
    data: categories,
    axisTick: { show: false },
    axisLabel: { ...baseAxisLabel, hideOverlap: true, interval: 'auto', margin: 10, formatter: formatDate },
    axisLine: { lineStyle: { color: chartColors.axis } },
  };

  if (view === 'returns') {
    return {
      animation: false,
      backgroundColor: chartColors.bg,
      grid: { left: 14, right: 14, top: 22, bottom: 48, containLabel: true },
      dataZoom: [
        { type: 'inside', xAxisIndex: 0, filterMode: 'none' },
        { type: 'slider', xAxisIndex: 0, height: 16, bottom: 8, borderColor: chartColors.axis, fillerColor: 'rgba(255,107,0,.12)', handleStyle: { color: chartColors.accent }, textStyle: { color: chartColors.text, fontSize: 9 } },
      ],
      xAxis: commonAxis,
      yAxis: {
        type: 'value',
        axisLabel: { ...baseAxisLabel, formatter: '{value}%' },
        splitLine: { lineStyle: { color: chartColors.split } },
      },
      tooltip: {
        trigger: 'axis',
        confine: true,
        ...baseTooltip,
        formatter: (params: Array<{ axisValue: string; value: number }>) => (
          `${params[0]?.axisValue ?? ''}<br/>累计价格变化：${(params[0]?.value ?? 0).toFixed(2)}%`
        ),
      },
      series: [{
        type: 'line',
        data: series.map((point) => (point.close / base - 1) * 100),
        showSymbol: false,
        lineStyle: { color: chartColors.asset, width: 1.8 },
        areaStyle: { color: 'rgba(66, 165, 245, 0.08)' },
      }],
    };
  }

  if (view === 'volume') {
    return {
      animation: false,
      backgroundColor: chartColors.bg,
      grid: { left: 14, right: 14, top: 22, bottom: 48, containLabel: true },
      dataZoom: [
        { type: 'inside', xAxisIndex: 0, filterMode: 'none' },
        { type: 'slider', xAxisIndex: 0, height: 16, bottom: 8, borderColor: chartColors.axis, fillerColor: 'rgba(255,107,0,.12)', handleStyle: { color: chartColors.accent }, textStyle: { color: chartColors.text, fontSize: 9 } },
      ],
      xAxis: commonAxis,
      yAxis: {
        type: 'value',
        axisLabel: {
          ...baseAxisLabel,
          formatter: (value: number) => (value >= 1e8 ? `${(value / 1e8).toFixed(1)}亿` : `${(value / 1e4).toFixed(0)}万`),
        },
        splitLine: { lineStyle: { color: chartColors.split } },
      },
      tooltip: { trigger: 'axis', confine: true, ...baseTooltip },
      series: [{
        type: 'bar',
        data: series.map((point) => ({
          value: point.volume,
          itemStyle: { color: point.close >= point.open ? chartColors.volumeUp : chartColors.volumeDown },
        })),
      }],
    };
  }

  const marketLevels = showReferences && referenceLevels ? referenceLevels : null;
  const lowBound = marketLevels ? Math.min(...series.map((point) => point.low), marketLevels.risk) : undefined;
  const highBound = marketLevels ? Math.max(...series.map((point) => point.high), marketLevels.target) : undefined;
  const yPadding = lowBound !== undefined && highBound !== undefined ? Math.max((highBound - lowBound) * 0.05, 0.01) : 0;

  return {
    animation: false,
    backgroundColor: chartColors.bg,
    axisPointer: { link: [{ xAxisIndex: 'all' }] },
    grid: [
      { left: 14, right: 14, top: 24, height: '58%', containLabel: true },
      { left: 14, right: 14, top: '74%', height: '12%', containLabel: true },
    ],
    dataZoom: [
      { type: 'inside', xAxisIndex: [0, 1], filterMode: 'none' },
      {
        type: 'slider',
        xAxisIndex: [0, 1],
        height: 16,
        bottom: 6,
        borderColor: chartColors.axis,
        fillerColor: 'rgba(255,107,0,.12)',
        handleStyle: { color: chartColors.accent },
        textStyle: { color: chartColors.text, fontSize: 9 },
      },
    ],
    xAxis: [
      { ...commonAxis, gridIndex: 0, axisLabel: { show: false } },
      { ...commonAxis, gridIndex: 1 },
    ],
    yAxis: [
      {
        type: 'value',
        scale: true,
        gridIndex: 0,
        min: lowBound === undefined ? undefined : lowBound - yPadding,
        max: highBound === undefined ? undefined : highBound + yPadding,
        axisLabel: { ...baseAxisLabel },
        splitLine: { lineStyle: { color: chartColors.split } },
        axisLine: { show: false },
        axisTick: { show: false },
      },
      {
        type: 'value',
        gridIndex: 1,
        axisLabel: { show: false },
        splitLine: { show: false },
        axisLine: { show: false },
        axisTick: { show: false },
      },
    ],
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'cross', crossStyle: { color: chartColors.cross } },
      confine: true,
      ...baseTooltip,
      formatter: (params: Array<{ axisValue: string; seriesType: string; data: number[] | { value: number } }>) => {
        const candle = params.find((item) => item.seriesType === 'candlestick');
        const [open = 0, close = 0, low = 0, high = 0] = Array.isArray(candle?.data) ? candle.data : [];
        const change = open === 0 ? 0 : (close / open - 1) * 100;
        const tone = change >= 0 ? chartColors.up : chartColors.down;
        return [
          `<b style="font-size:12px">${params[0]?.axisValue ?? ''}</b>`,
          `<span style="color:#8a8a8a">开</span> ${open.toFixed(3)}　<span style="color:#8a8a8a">高</span> ${high.toFixed(3)}`,
          `<span style="color:#8a8a8a">收</span> ${close.toFixed(3)}　<span style="color:#8a8a8a">低</span> ${low.toFixed(3)}`,
          `<span style="color:${tone};font-weight:700">${change >= 0 ? '▲' : '▼'} ${change >= 0 ? '+' : ''}${change.toFixed(2)}%</span>`,
        ].join('<br/>');
      },
    },
    series: [
      {
        type: 'candlestick',
        name: '日K',
        xAxisIndex: 0,
        yAxisIndex: 0,
        data: series.map((point) => [point.open, point.close, point.low, point.high]),
        barMinWidth: 4,
        barMaxWidth: 14,
        itemStyle: {
          color: chartColors.up,
          color0: chartColors.down,
          borderColor: chartColors.up,
          borderColor0: chartColors.down,
          borderWidth: 1.2,
        },
        markArea: marketLevels
          ? {
              silent: true,
              label: { show: false },
              data: [
                [{ yAxis: marketLevels.currentClose, itemStyle: { color: 'rgba(0,200,83,.05)' } }, { yAxis: marketLevels.target }],
                [{ yAxis: marketLevels.risk, itemStyle: { color: 'rgba(255,82,82,.05)' } }, { yAxis: marketLevels.currentClose }],
              ],
            }
          : undefined,
        markLine: marketLevels
          ? {
              symbol: 'none',
              precision: 3,
              animation: false,
              data: [
                {
                  yAxis: marketLevels.previousHigh,
                  lineStyle: { color: chartColors.amber, type: 'dashed', width: 1 },
                  label: { formatter: `前日高 ${marketLevels.previousHigh.toFixed(3)}`, color: chartColors.amber, position: 'insideEndTop', fontSize: 9 },
                },
                {
                  yAxis: marketLevels.previousLow,
                  lineStyle: { color: chartColors.amber, type: 'dashed', width: 1 },
                  label: { formatter: `前日低 ${marketLevels.previousLow.toFixed(3)}`, color: chartColors.amber, position: 'insideEndBottom', fontSize: 9 },
                },
                {
                  yAxis: marketLevels.target,
                  lineStyle: { color: chartColors.up, type: 'solid', width: 1 },
                  label: { formatter: `目标 ${marketLevels.target.toFixed(3)}`, color: chartColors.up, position: 'insideStartTop', fontSize: 9 },
                },
                {
                  yAxis: marketLevels.risk,
                  lineStyle: { color: chartColors.down, type: 'solid', width: 1 },
                  label: { formatter: `风险 ${marketLevels.risk.toFixed(3)}`, color: chartColors.down, position: 'insideStartBottom', fontSize: 9 },
                },
                {
                  yAxis: marketLevels.currentClose,
                  lineStyle: { color: '#78909c', type: 'dotted', width: 1 },
                  label: { formatter: `收盘 ${marketLevels.currentClose.toFixed(3)}`, color: '#90a4ae', position: 'insideStart', fontSize: 9 },
                },
              ],
            }
          : undefined,
      },
      {
        type: 'bar',
        name: '成交量',
        xAxisIndex: 1,
        yAxisIndex: 1,
        data: series.map((point) => ({
          value: point.volume,
          itemStyle: { color: point.close >= point.open ? chartColors.volumeUp : chartColors.volumeDown },
        })),
        barMinWidth: 3,
        barMaxWidth: 12,
      },
    ],
  };
}

export function buildDrawdownOption(result: BacktestResult) {
  return {
    animation: false,
    backgroundColor: chartColors.bg,
    grid: { left: 12, right: 12, top: 16, bottom: 24, containLabel: true },
    tooltip: { trigger: 'axis', confine: true, ...baseTooltip },
    xAxis: {
      type: 'category',
      data: result.curve.map((point) => point.date),
      axisLabel: { ...baseAxisLabel, hideOverlap: true },
      axisLine: { lineStyle: { color: chartColors.axis } },
    },
    yAxis: {
      type: 'value',
      max: 0,
      axisLabel: { ...baseAxisLabel, formatter: '{value}%' },
      splitLine: { lineStyle: { color: chartColors.split } },
    },
    series: [{
      type: 'line',
      data: result.curve.map((point) => point.drawdownPercent),
      showSymbol: false,
      lineStyle: { color: chartColors.down },
      areaStyle: { color: 'rgba(255, 82, 82, 0.12)' },
    }],
  };
}
