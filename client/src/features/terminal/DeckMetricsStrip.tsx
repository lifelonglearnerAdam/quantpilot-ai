import { LockKeyhole } from 'lucide-react';

import type { BacktestResult } from '@shared/market-research.interface';

interface DeckMetricsStripProps {
  result: BacktestResult | null;
}

function signedPercent(value: number, digits = 2) {
  return `${value > 0 ? '+' : ''}${value.toFixed(digits)}%`;
}

function compactCurrency(value: number) {
  if (Math.abs(value) >= 100_000_000) return `¥${(value / 100_000_000).toFixed(2)}亿`;
  if (Math.abs(value) >= 10_000) return `¥${(value / 10_000).toFixed(1)}万`;
  return `¥${value.toFixed(0)}`;
}

function tone(value: number) {
  return value > 0 ? 'positive' : value < 0 ? 'negative' : 'neutral';
}

export default function DeckMetricsStrip({ result }: DeckMetricsStripProps) {
  if (!result) {
    return (
      <div className="td-metrics">
        {['样本外年化', '黄金对照', '最大回撤', '交易成本', '研究裁决'].map((label) => (
          <div key={label} className="td-metric">
            <span>{label}</span>
            <strong className="neutral">—</strong>
            <small>等待真实回测</small>
          </div>
        ))}
      </div>
    );
  }

  const oos = result.metrics.outOfSample;
  const gold = result.benchmarks.find((item) => item.id === 'gold');

  return (
    <div className="td-metrics" aria-label="样本外指标">
      <div className="td-metric">
        <span>样本外年化</span>
        <strong className={tone(oos.cagrPercent)}>{signedPercent(oos.cagrPercent)}</strong>
        <small>{result.data.splitDate} 之后 · {result.data.outOfSampleDays} 日</small>
      </div>
      <div className="td-metric">
        <span>相对黄金</span>
        <strong className={tone(result.comparison.versusGoldOosCagrPercent)}>
          {signedPercent(result.comparison.versusGoldOosCagrPercent)}
        </strong>
        <small>黄金 OOS {gold ? signedPercent(gold.metrics.outOfSample.cagrPercent) : '—'}</small>
      </div>
      <div className="td-metric">
        <span>样本外回撤</span>
        <strong className="negative">-{oos.maxDrawdownPercent.toFixed(2)}%</strong>
        <small>{oos.maxDrawdownPeakDate ?? '—'} → {oos.maxDrawdownTroughDate ?? '—'}</small>
      </div>
      <div className="td-metric">
        <span>估算摩擦</span>
        <strong>{compactCurrency(result.execution.estimatedTotalCost)}</strong>
        <small>{result.execution.tradeCount} 笔 · 换手 {result.execution.totalTurnoverPercent}%</small>
      </div>
      <aside className="td-verdict">
        <span>研究裁决</span>
        <strong>{result.verdict.title}</strong>
        <b><LockKeyhole size={12} />真实资金关闭</b>
      </aside>
    </div>
  );
}
