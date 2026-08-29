import { lazy, Suspense, useMemo, useState } from 'react';
import { LoaderCircle, Target } from 'lucide-react';

import {
  calculateMarketReferenceLevels,
  filterPriceSeriesByRange,
  MARKET_PRICE_RANGES,
  type MarketPriceRange,
} from '@client/src/features/research-workspace/price-range';
import {
  buildCandlestickOption,
  buildEquityOption,
  equitySeriesMeta,
  type EquityChartView,
  type EquitySeriesId,
  type MarketChartView,
} from '@client/src/features/terminal/chart-theme';
import type { BacktestResult, MarketSymbol } from '@shared/market-research.interface';

const LightChart = lazy(() => import('@client/src/features/research-workspace/LightChart'));

interface DeckMainChartProps {
  result: BacktestResult | null;
  selectedSymbol: MarketSymbol | string;
  loading: boolean;
  onRunSelected: () => void;
}

type ChartMode = 'price' | 'equity';

export default function DeckMainChart({
  result,
  selectedSymbol,
  loading,
  onRunSelected,
}: DeckMainChartProps) {
  const [mode, setMode] = useState<ChartMode>('price');
  const [priceView, setPriceView] = useState<MarketChartView>('candle');
  const [equityView, setEquityView] = useState<EquityChartView>('wealth');
  const [range, setRange] = useState<MarketPriceRange>('1m');
  const [showReferences, setShowReferences] = useState(true);
  const [visible, setVisible] = useState<Record<EquitySeriesId, boolean>>({
    strategy: true,
    asset: true,
    gold: true,
    cash: false,
    sector: true,
  });

  const hasPriceForSelection = Boolean(result && result.asset.symbol === selectedSymbol && result.priceSeries.length > 1);
  const series = useMemo(
    () => (result && hasPriceForSelection ? filterPriceSeriesByRange(result.priceSeries, range) : []),
    [hasPriceForSelection, range, result],
  );
  const referenceLevels = useMemo(
    () => (result && hasPriceForSelection ? calculateMarketReferenceLevels(result.priceSeries) : null),
    [hasPriceForSelection, result],
  );

  const option = useMemo(() => {
    if (!result) return null;
    if (mode === 'equity') return buildEquityOption(result, equityView, visible, true);
    if (!hasPriceForSelection || series.length < 2) return null;
    return buildCandlestickOption(series, range, priceView, referenceLevels, showReferences);
  }, [equityView, hasPriceForSelection, mode, priceView, range, referenceLevels, result, series, showReferences, visible]);

  const seriesMeta = result?.benchmarks.some((benchmark) => benchmark.id === 'sector_equal_weight')
    ? equitySeriesMeta
    : equitySeriesMeta.filter((item) => item.id !== 'sector');

  return (
    <section className="td-panel td-chart" aria-label="主图">
      <header className="td-panel-head">
        <h3>{mode === 'price' ? `${selectedSymbol} · 日 K` : '策略净值'}</h3>
        <small>
          {mode === 'price'
            ? hasPriceForSelection
              ? `${series[0]?.date ?? '—'} — ${series.at(-1)?.date ?? '—'} · ${series.length} bars`
              : '需加载该标的历史'
            : result
              ? `${result.asset.symbol} · ${result.strategy.name}`
              : '无回测结果'}
        </small>
      </header>
      <div className="td-chart-tools" role="toolbar" aria-label="主图工具">
        <button className={mode === 'price' ? 'active' : ''} onClick={() => setMode('price')}>价格</button>
        <button className={mode === 'equity' ? 'active' : ''} onClick={() => setMode('equity')}>净值</button>
        <span className="sep" />
        {mode === 'price' ? (
          <>
            {MARKET_PRICE_RANGES.map(({ id, label }) => (
              <button key={id} className={range === id ? 'active' : ''} onClick={() => setRange(id)}>{label}</button>
            ))}
            <span className="sep" />
            {([['candle', 'K线'], ['returns', '累计'], ['volume', '成交量']] as const).map(([id, label]) => (
              <button key={id} className={priceView === id ? 'active' : ''} onClick={() => setPriceView(id)}>{label}</button>
            ))}
            <button
              className={showReferences ? 'active' : ''}
              aria-pressed={showReferences}
              onClick={() => setShowReferences((current) => !current)}
            >
              <Target size={11} /> 参考线
            </button>
          </>
        ) : (
          <>
            {([['wealth', '资金'], ['relative', '相对'], ['drawdown', '回撤']] as const).map(([id, label]) => (
              <button key={id} className={equityView === id ? 'active' : ''} onClick={() => setEquityView(id)}>{label}</button>
            ))}
            <span className="sep" />
            {seriesMeta.map((item) => (
              <button
                key={item.id}
                className={visible[item.id] ? 'active' : ''}
                onClick={() => setVisible((current) => ({ ...current, [item.id]: !current[item.id] }))}
              >
                {item.name}
              </button>
            ))}
          </>
        )}
        <span className="td-chart-meta">公开日线 · dataZoom</span>
      </div>
      {!result || !option ? (
        <div className="td-chart-empty">
          {loading ? <LoaderCircle className="spin" size={22} /> : null}
          <b>{loading ? '正在读取真实行情' : mode === 'price' && result && !hasPriceForSelection ? `${selectedSymbol} 尚未加载历史` : '暂无图表数据'}</b>
          <p>
            {mode === 'price' && result && !hasPriceForSelection
              ? '点击下方按钮以该标的运行真实回测，主图将切换到其日线。'
              : '运行回测后显示 K 线与净值曲线。'}
          </p>
          {!loading && mode === 'price' && result && !hasPriceForSelection && (
            <button className="rw-primary" onClick={onRunSelected}>加载 {selectedSymbol} 历史</button>
          )}
        </div>
      ) : (
        <Suspense fallback={<div className="td-chart-empty"><LoaderCircle className="spin" size={20} />加载图表</div>}>
          <LightChart option={option} height={360} />
        </Suspense>
      )}
    </section>
  );
}
