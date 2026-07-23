import { BadRequestException, Injectable } from '@nestjs/common';

import type { BacktestRequest } from '@shared/market-research.interface';
import { ASSET_CATALOG, INDUSTRY_ETF_POOL, STRATEGIES } from './asset-catalog';
import { runBacktestEngine } from './backtest-engine';
import { buildDataCoverage } from './data-coverage';
import { MarketDataService } from './market-data.service';
import { MarketIntelligenceService } from './market-intelligence.service';
import { EarningsFeedService } from './earnings-feed.service';

@Injectable()
export class MarketResearchService {
  constructor(
    private readonly marketData: MarketDataService,
    private readonly marketIntelligence: MarketIntelligenceService,
    private readonly earningsFeed: EarningsFeedService,
  ) {}

  catalog() {
    return {
      assets: this.marketData.catalog(),
      strategies: Object.entries(STRATEGIES).map(([id, strategy]) => ({ id, ...strategy })),
      defaults: {
        symbol: 'CSI300',
        strategy: 'sma_20_60',
        startDate: '2016-01-01',
        initialCapital: 100_000,
        feeBps: 10,
        slippageBps: 5,
        cashYieldPercent: 2,
      },
    };
  }

  overview(forceRefresh = false) {
    return this.marketData.overview(forceRefresh);
  }

  dataCoverage() {
    return buildDataCoverage();
  }

  intelligence(forceRefresh = false) {
    return this.marketIntelligence.getFeed(forceRefresh);
  }

  earnings(symbol: string, forceRefresh = false) {
    return this.earningsFeed.getFeed(symbol, forceRefresh);
  }

  history(symbol: string, startDate: string, endDate: string) {
    return this.marketData.history(symbol, startDate, endDate);
  }

  async backtest(request: BacktestRequest) {
    if (request.startDate >= request.endDate) throw new BadRequestException('开始日期必须早于结束日期');
    if (!ASSET_CATALOG[request.symbol] || !STRATEGIES[request.strategy]) {
      throw new BadRequestException('不支持该标的或策略');
    }
    if (request.strategy === 'industry_top2_6m_sma120' && request.symbol !== 'CSI300') {
      throw new BadRequestException('十行业 ETF 轮动固定使用沪深300 ETF作为120日市场风控基准');
    }
    const rotationWarmupStart = request.strategy === 'industry_top2_6m_sma120'
      ? new Date(Date.parse(`${request.startDate}T00:00:00Z`) - 300 * 86_400_000).toISOString().slice(0, 10)
      : request.startDate;
    const [assetSeries, goldSeries, ...industrySeries] = await Promise.all([
      this.marketData.history(request.symbol, rotationWarmupStart, request.endDate, request.strategy === 'industry_top2_6m_sma120' ? 16 : 15),
      this.marketData.history('GOLD_ETF', request.startDate, request.endDate),
      ...(request.strategy === 'industry_top2_6m_sma120'
        ? INDUSTRY_ETF_POOL.map((asset) => this.marketData.industryEtfHistory(asset, rotationWarmupStart, request.endDate, 16))
        : []),
    ]);
    const rotationSeries = request.strategy === 'industry_top2_6m_sma120'
      ? industrySeries.map((series, index) => ({
          definition: INDUSTRY_ETF_POOL[index],
          bars: series.bars,
          source: series.source,
        }))
      : undefined;
    return runBacktestEngine({
      request,
      assetBars: assetSeries.bars,
      goldBars: goldSeries.bars,
      assetSource: assetSeries.source,
      goldSource: goldSeries.source,
      rotationSeries,
    });
  }
}
