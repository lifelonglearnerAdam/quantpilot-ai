import type { AssetDefinition, MarketSymbol, StrategyId } from '@shared/market-research.interface';

export const ASSET_CATALOG: Record<MarketSymbol, AssetDefinition> = {
  CSI300: {
    symbol: 'CSI300',
    name: '沪深300',
    market: '中国 A 股',
    assetType: 'index',
    currency: 'CNY',
    eastmoneySecId: '1.000300',
    yahooSymbol: '000300.SS',
    description: '沪深两市规模大、流动性较好的 300 只证券组成的宽基指数。',
  },
  GOLD_ETF: {
    symbol: 'GOLD_ETF',
    name: '黄金 ETF（518880）',
    market: '上海证券交易所',
    assetType: 'etf',
    currency: 'CNY',
    eastmoneySecId: '1.518880',
    yahooSymbol: '518880.SS',
    description: '华安黄金 ETF，作为人民币黄金资产的可交易公开基准。',
  },
  CSI500: {
    symbol: 'CSI500',
    name: '中证500',
    market: '中国 A 股',
    assetType: 'index',
    currency: 'CNY',
    eastmoneySecId: '1.000905',
    yahooSymbol: '000905.SS',
    description: '剔除沪深300成份后规模较大、流动性较好的 500 只证券。',
  },
  SSE50: {
    symbol: 'SSE50',
    name: '上证50',
    market: '上海证券交易所',
    assetType: 'index',
    currency: 'CNY',
    eastmoneySecId: '1.000016',
    yahooSymbol: '000016.SS',
    description: '上海证券市场规模大、流动性好的 50 只代表性证券。',
  },
};

export const STRATEGIES: Record<StrategyId, {
  name: string;
  description: string;
  parameters: Record<string, number | string>;
}> = {
  buy_hold: {
    name: '买入并持有',
    description: '期初买入目标资产并持有到期末；计入一次买入摩擦成本。',
    parameters: { allocationPercent: 100 },
  },
  sma_20_60: {
    name: '20 / 60 日双均线',
    description: '短均线高于长均线时持有，否则持有现金；信号延迟一个交易日执行。',
    parameters: { shortWindow: 20, longWindow: 60 },
  },
  sma_50_200: {
    name: '50 / 200 日长期趋势',
    description: '50 日均线高于 200 日均线时持有，否则持有现金；不自动调参。',
    parameters: { shortWindow: 50, longWindow: 200 },
  },
  monthly_50_30_20: {
    name: '月度再平衡 50 / 30 / 20',
    description: '目标资产、黄金 ETF 与现金按 50% / 30% / 20% 配置，每月首个交易日再平衡。',
    parameters: { targetAssetPercent: 50, goldPercent: 30, cashPercent: 20, rebalance: 'monthly' },
  },
};

export function isMarketSymbol(value: string): value is MarketSymbol {
  return Object.prototype.hasOwnProperty.call(ASSET_CATALOG, value);
}

