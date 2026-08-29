import { useEffect, useMemo, useState } from 'react';

import type { MarketOverview, MarketSymbol } from '@shared/market-research.interface';

interface MarketTickerBarProps {
  overview: MarketOverview | null;
  activeSymbol?: MarketSymbol | string | null;
  onSelectSymbol?: (symbol: MarketSymbol) => void;
}

function signedPercent(value: number | null | undefined) {
  if (value === null || value === undefined) return '—';
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
}

function tone(value: number | null | undefined) {
  if (value === null || value === undefined || value === 0) return 'neutral';
  return value > 0 ? 'positive' : 'negative';
}

export default function MarketTickerBar({
  overview,
  activeSymbol,
  onSelectSymbol,
}: MarketTickerBarProps) {
  const [now, setNow] = useState(() => new Date());
  const weekendClosed = [0, 6].includes(now.getDay());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const snapshots = overview?.snapshots ?? [];
  const latestDate = useMemo(
    () => snapshots.map((item) => item.date).filter((value): value is string => Boolean(value)).sort().at(-1) ?? null,
    [snapshots],
  );

  return (
    <div className="tm-ticker" role="region" aria-label="公开日线行情条">
      <div className={`tm-ticker-status ${weekendClosed ? 'closed' : 'open'}`}>
        <i className="pulse" />
        {weekendClosed ? '周末休市' : '交易日 · 日线'}
        <span>· 非实时</span>
      </div>
      <div className="tm-ticker-track">
        {snapshots.length === 0 ? (
          <span className="tm-ticker-item unavailable">
            <span className="sym">MARKET</span>
            <span className="meta">行情加载中或暂时不可用</span>
          </span>
        ) : snapshots.map((item) => (
          <button
            key={item.symbol}
            type="button"
            className={`tm-ticker-item ${item.status !== 'available' ? 'unavailable' : ''} ${activeSymbol === item.symbol ? 'active' : ''}`}
            onClick={() => onSelectSymbol?.(item.symbol)}
            title={`${item.name} · ${item.provider ?? '无来源'} · ${item.date ?? '无日期'}`}
          >
            <span className="sym">{item.symbol}</span>
            <span className="px terminal-mono">
              {item.close === null ? '—' : item.close.toLocaleString('zh-CN', { maximumFractionDigits: 3 })}
            </span>
            <span className={`chg terminal-mono ${tone(item.dailyChangePercent)}`}>
              {signedPercent(item.dailyChangePercent)}
            </span>
            <span className="meta">{item.date ?? '—'}</span>
          </button>
        ))}
      </div>
      <div className="tm-ticker-clock">
        <span className="date">{latestDate ? `源日 ${latestDate}` : '源日 —'}</span>
        <span>{now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>
      </div>
    </div>
  );
}
