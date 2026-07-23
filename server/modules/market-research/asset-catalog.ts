import type { AssetDefinition, MarketSymbol, StrategyId } from '@shared/market-research.interface';

export interface IndustryEtfDefinition {
  code: string;
  name: string;
  sector: string;
  eastmoneySecId: string;
  yahooSymbol: string;
}

export const INDUSTRY_ETF_POOL: IndustryEtfDefinition[] = [
  { code: '159930', name: '能源ETF汇添富', sector: '能源', eastmoneySecId: '0.159930', yahooSymbol: '159930.SZ' },
  { code: '512400', name: '有色金属ETF南方', sector: '有色金属', eastmoneySecId: '1.512400', yahooSymbol: '512400.SS' },
  { code: '512660', name: '军工ETF国泰', sector: '国防军工', eastmoneySecId: '1.512660', yahooSymbol: '512660.SS' },
  { code: '159939', name: '信息技术ETF广发', sector: '信息技术', eastmoneySecId: '0.159939', yahooSymbol: '159939.SZ' },
  { code: '159928', name: '消费ETF汇添富', sector: '主要消费', eastmoneySecId: '0.159928', yahooSymbol: '159928.SZ' },
  { code: '159936', name: '可选消费ETF广发', sector: '可选消费', eastmoneySecId: '0.159936', yahooSymbol: '159936.SZ' },
  { code: '512010', name: '医药ETF易方达', sector: '医药卫生', eastmoneySecId: '1.512010', yahooSymbol: '512010.SS' },
  { code: '512800', name: '银行ETF华宝', sector: '银行', eastmoneySecId: '1.512800', yahooSymbol: '512800.SS' },
  { code: '512880', name: '证券ETF国泰', sector: '证券', eastmoneySecId: '1.512880', yahooSymbol: '512880.SS' },
  { code: '512200', name: '房地产ETF南方', sector: '房地产', eastmoneySecId: '1.512200', yahooSymbol: '512200.SS' },
];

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
  HANGSENG_INDEX: {
    symbol: 'HANGSENG_INDEX',
    name: '恒生指数（HSI）',
    market: '香港交易所指数',
    assetType: 'index',
    currency: 'HKD',
    eastmoneySecId: '100.HSI',
    yahooSymbol: '^HSI',
    description: '港股大盘指数点位，用于港股市场诊断；指数本身不可直接买入。',
  },
  HSTECH_QDII: {
    symbol: 'HSTECH_QDII',
    name: '恒生科技 ETF（513180）',
    market: '上海证券交易所',
    assetType: 'etf',
    currency: 'CNY',
    eastmoneySecId: '1.513180',
    yahooSymbol: '513180.SS',
    description: '华夏恒生科技 ETF（QDII），人民币可交易港股科技代理；需考虑汇率、溢价和跟踪误差。',
  },
  DOW_JONES: {
    symbol: 'DOW_JONES',
    name: '道琼斯工业平均指数（DJIA）',
    market: '美国市场指数',
    assetType: 'index',
    currency: 'USD',
    eastmoneySecId: '100.DJIA',
    yahooSymbol: '^DJI',
    description: '美国道琼斯工业平均指数点位，用于美国市场诊断；指数本身不可直接买入。',
  },
  DOW30_QDII: {
    symbol: 'DOW30_QDII',
    name: '道琼斯 ETF（513400）',
    market: '上海证券交易所',
    assetType: 'etf',
    currency: 'CNY',
    eastmoneySecId: '1.513400',
    yahooSymbol: '513400.SS',
    description: '鹏华道琼斯 ETF（QDII），人民币可交易道琼斯代理；历史较短，必须单独看样本外表现。',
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
  industry_top2_6m_sma120: {
    name: '十行业 ETF · 6个月动量前2 + 120日风控',
    description: '每月按过去126个交易日收益选择十行业ETF前2名等权持有；沪深300低于120日均线时转为现金。',
    parameters: { momentumLookbackDays: 126, selectedCount: 2, marketSmaDays: 120, rebalance: 'monthly' },
  },
};

export function isMarketSymbol(value: string): value is MarketSymbol {
  return Object.prototype.hasOwnProperty.call(ASSET_CATALOG, value);
}
