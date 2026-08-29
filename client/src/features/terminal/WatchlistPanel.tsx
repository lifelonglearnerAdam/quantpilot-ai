import type { ResearchCatalog } from '@client/src/api/market-research';
import type { MarketOverview, MarketSymbol } from '@shared/market-research.interface';

const fallbackAssets: ResearchCatalog['assets'] = [
  { symbol: 'CSI300', name: '沪深300 ETF（510300）', market: '上海证券交易所', assetType: 'etf', currency: 'CNY', description: '' },
  { symbol: 'GOLD_ETF', name: '黄金 ETF（518880）', market: '上海证券交易所', assetType: 'etf', currency: 'CNY', description: '' },
  { symbol: 'CSI500', name: '中证500 ETF（510500）', market: '上海证券交易所', assetType: 'etf', currency: 'CNY', description: '' },
  { symbol: 'SSE50', name: '上证50 ETF（510050）', market: '上海证券交易所', assetType: 'etf', currency: 'CNY', description: '' },
  { symbol: 'SP500_QDII', name: '标普500 QDII ETF（513650）', market: '上海证券交易所', assetType: 'etf', currency: 'CNY', description: '' },
  { symbol: 'NASDAQ100_QDII', name: '纳指100 QDII ETF（513100）', market: '上海证券交易所', assetType: 'etf', currency: 'CNY', description: '' },
  { symbol: 'HANGSENG_INDEX', name: '恒生指数（HSI）', market: '香港交易所指数', assetType: 'index', currency: 'HKD', description: '' },
  { symbol: 'HSTECH_QDII', name: '恒生科技 ETF（513180）', market: '上海证券交易所', assetType: 'etf', currency: 'CNY', description: '' },
  { symbol: 'DOW_JONES', name: '道琼斯工业平均指数（DJIA）', market: '美国市场指数', assetType: 'index', currency: 'USD', description: '' },
  { symbol: 'DOW30_QDII', name: '道琼斯 ETF（513400）', market: '上海证券交易所', assetType: 'etf', currency: 'CNY', description: '' },
];

interface WatchlistPanelProps {
  catalog: ResearchCatalog | null;
  overview: MarketOverview | null;
  selected: MarketSymbol | string;
  onSelect: (symbol: MarketSymbol) => void;
  onTrade?: (symbol: MarketSymbol) => void;
}

function signedPercent(value: number | null | undefined) {
  if (value === null || value === undefined) return '—';
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
}

function tone(value: number | null | undefined) {
  if (value === null || value === undefined || value === 0) return 'neutral';
  return value > 0 ? 'positive' : 'negative';
}

export default function WatchlistPanel({
  catalog,
  overview,
  selected,
  onSelect,
  onTrade,
}: WatchlistPanelProps) {
  const assets = catalog?.assets ?? fallbackAssets;
  const snapshotMap = new Map((overview?.snapshots ?? []).map((item) => [item.symbol, item]));

  return (
    <section className="td-panel td-watchlist" aria-label="自选行情">
      <header className="td-panel-head">
        <h3>Watchlist</h3>
        <small>{assets.length} 标的 · 日线</small>
      </header>
      <div className="td-panel-body">
        {assets.map((asset) => {
          const snap = snapshotMap.get(asset.symbol);
          const unavailable = !snap || snap.status !== 'available';
          const tradable = asset.assetType === 'etf';
          return (
            <div
              key={asset.symbol}
              className={`td-wl-row ${selected === asset.symbol ? 'active' : ''} ${unavailable ? 'unavailable' : ''}`}
            >
              <button
                type="button"
                className="td-wl-main"
                onClick={() => onSelect(asset.symbol)}
              >
                <span className="sym">{asset.symbol}</span>
                <span className={`px ${tone(snap?.dailyChangePercent)}`}>
                  {snap?.close == null ? '—' : snap.close.toLocaleString('zh-CN', { maximumFractionDigits: 3 })}
                </span>
                <span className="name">{asset.name}</span>
                <span className={`chg ${tone(snap?.dailyChangePercent)}`}>
                  {signedPercent(snap?.dailyChangePercent)}
                </span>
              </button>
              {onTrade && (
                <button
                  type="button"
                  className="td-wl-trade"
                  disabled={!tradable || unavailable}
                  title={tradable ? `虚拟下单 ${asset.symbol}` : '指数不可交易'}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (!tradable || unavailable) return;
                    onTrade(asset.symbol);
                  }}
                >
                  下单
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
