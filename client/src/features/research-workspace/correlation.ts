import type { MarketChartPoint } from '@shared/market-research.interface';
import type { MarketSymbol } from '@shared/market-research.interface';

export interface CorrelationMatrix {
  symbols: MarketSymbol[];
  labels: string[];
  matrix: number[][];
  summary: string;
}

function dailyReturns(series: MarketChartPoint[]) {
  const returns: number[] = [];
  for (let index = 1; index < series.length; index += 1) {
    const prev = series[index - 1]?.close ?? 0;
    const next = series[index]?.close ?? 0;
    if (prev > 0 && next > 0) returns.push(next / prev - 1);
  }
  return returns;
}

function pearson(a: number[], b: number[]) {
  const n = Math.min(a.length, b.length);
  if (n < 10) return 0;
  const xs = a.slice(-n);
  const ys = b.slice(-n);
  const meanX = xs.reduce((sum, value) => sum + value, 0) / n;
  const meanY = ys.reduce((sum, value) => sum + value, 0) / n;
  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let index = 0; index < n; index += 1) {
    const dx = xs[index] - meanX;
    const dy = ys[index] - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }
  if (varX <= 0 || varY <= 0) return 0;
  return cov / Math.sqrt(varX * varY);
}

export function buildCorrelationMatrix(
  seriesBySymbol: Array<{ symbol: MarketSymbol; label: string; series: MarketChartPoint[] }>,
): CorrelationMatrix {
  const usable = seriesBySymbol.filter((item) => item.series.length >= 30);
  const returns = usable.map((item) => dailyReturns(item.series));
  const matrix = returns.map((rowReturns, rowIndex) => (
    returns.map((colReturns, colIndex) => (
      rowIndex === colIndex ? 1 : Number(pearson(rowReturns, colReturns).toFixed(2))
    ))
  ));
  const offDiag = matrix.flatMap((row, rowIndex) => row.filter((_, colIndex) => colIndex > rowIndex));
  const avg = offDiag.length ? offDiag.reduce((sum, value) => sum + value, 0) / offDiag.length : 0;
  return {
    symbols: usable.map((item) => item.symbol),
    labels: usable.map((item) => item.label),
    matrix,
    summary: usable.length < 2
      ? '相关矩阵需要至少 2 条有效价格序列'
      : `${usable.length} 资产 · 平均两两相关 ${avg.toFixed(2)}`,
  };
}
