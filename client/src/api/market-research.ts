import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';

import type {
  AssetDefinition,
  BacktestRequest,
  BacktestResult,
  DataCoverage,
  EarningsFeed,
  MarketIntelligenceFeed,
  MarketOverview,
  StrategyComparisonReport,
  StrategyId,
} from '@shared/market-research.interface';

export interface ResearchCatalog {
  assets: Array<Omit<AssetDefinition, 'eastmoneySecId' | 'yahooSymbol'>>;
  strategies: Array<{
    id: StrategyId;
    name: string;
    description: string;
    parameters: Record<string, number | string>;
  }>;
  defaults: Omit<BacktestRequest, 'endDate'>;
}

export async function getResearchCatalog(): Promise<ResearchCatalog> {
  const response = await axiosForBackend({ url: '/api/market-research/catalog', method: 'GET' });
  return response.data;
}

export async function getMarketOverview(forceRefresh = false): Promise<MarketOverview> {
  const response = await axiosForBackend({ url: '/api/market-research/overview', method: 'GET', params: forceRefresh ? { force: '1' } : undefined });
  return response.data;
}

export async function getDataCoverage(): Promise<DataCoverage> {
  const response = await axiosForBackend({ url: '/api/market-research/data-coverage', method: 'GET' });
  return response.data;
}

export async function getMarketIntelligence(forceRefresh = false): Promise<MarketIntelligenceFeed> {
  const response = await axiosForBackend({ url: '/api/market-research/intelligence', method: 'GET', params: forceRefresh ? { force: '1' } : undefined });
  return response.data;
}

export async function getEarningsFeed(symbol: string, forceRefresh = false): Promise<EarningsFeed> {
  const response = await axiosForBackend({ url: '/api/market-research/earnings', method: 'GET', params: { symbol, ...(forceRefresh ? { force: '1' } : {}) } });
  return response.data;
}

export async function runMarketBacktest(request: BacktestRequest): Promise<BacktestResult> {
  const response = await axiosForBackend({
    url: '/api/market-research/backtest',
    method: 'POST',
    data: request,
  });
  return response.data;
}

export async function compareMarketStrategies(
  request: Omit<BacktestRequest, 'strategy'> & { strategies?: StrategyId[] },
): Promise<StrategyComparisonReport> {
  const response = await axiosForBackend({
    url: '/api/market-research/compare-strategies',
    method: 'POST',
    data: request,
  });
  return response.data;
}

export async function getMarketHistory(symbol: string, startDate: string, endDate: string) {
  const response = await axiosForBackend({
    url: '/api/market-research/history',
    method: 'GET',
    params: { symbol, startDate, endDate },
  });
  return response.data as {
    symbol: string;
    bars: Array<{ date: string; open: number; high: number; low: number; close: number; volume: number; amount: number | null }>;
    source: { providerLabel: string; fetchedAt: string };
  };
}
