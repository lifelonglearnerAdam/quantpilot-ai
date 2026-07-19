import type { AssetDefinition, MarketSymbol, StrategyId } from '@shared/market-research.interface';

export const ASSET_CATALOG: Record<MarketSymbol, AssetDefinition> = {
  CSI300: {
    symbol: 'CSI300',
    name: '沪深300 ETF（510300）',
    market: '上海证券交易所',
    assetType: 'etf',
    currency: 'CNY',
    eastmoneySecId: '1.510300',
    yahooSymbol: '510300.SS',
    description: '跟踪沪深300指数的可交易ETF，用于替代不可直接交易的指数曲线。',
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
    name: '中证500 ETF（510500）',
    market: '上海证券交易所',
    assetType: 'etf',
    currency: 'CNY',
    eastmoneySecId: '1.510500',
    yahooSymbol: '510500.SS',
    description: '跟踪中证500指数的可交易ETF，代表A股中盘风格。',
  },
  SSE50: {
    symbol: 'SSE50',
    name: '上证50 ETF（510050）',
    market: '上海证券交易所',
    assetType: 'etf',
    currency: 'CNY',
    eastmoneySecId: '1.510050',
    yahooSymbol: '510050.SS',
    description: '跟踪上证50指数的可交易ETF，代表大盘蓝筹风格。',
  },
  SP500_QDII: {
    symbol: 'SP500_QDII',
    name: '标普500 QDII ETF（513650）',
    market: '上海证券交易所',
    assetType: 'etf',
    currency: 'CNY',
    eastmoneySecId: '1.513650',
    yahooSymbol: '513650.SS',
    description: '南方标普500 ETF（QDII）。研究证据显示存在溢价风险，严格门禁未授权买入。',
  },
  NASDAQ100_QDII: {
    symbol: 'NASDAQ100_QDII',
    name: '纳指100 QDII ETF（513100）',
    market: '上海证券交易所',
    assetType: 'etf',
    currency: 'CNY',
    eastmoneySecId: '1.513100',
    yahooSymbol: '513100.SS',
    description: '国泰纳斯达克100 ETF。研究证据显示存在溢价风险，严格门禁未授权买入。',
  },
};

export const MARKET_SYMBOLS = Object.keys(ASSET_CATALOG) as MarketSymbol[];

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
