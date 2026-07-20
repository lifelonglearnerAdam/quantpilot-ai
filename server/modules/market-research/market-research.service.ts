import { BadRequestException, Injectable } from '@nestjs/common';

import type { BacktestRequest } from '@shared/market-research.interface';
import { ASSET_CATALOG, STRATEGIES } from './asset-catalog';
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
    const [assetSeries, goldSeries] = await Promise.all([
      this.marketData.history(request.symbol, request.startDate, request.endDate),
      this.marketData.history('GOLD_ETF', request.startDate, request.endDate),
    ]);
    return runBacktestEngine({
      request,
      assetBars: assetSeries.bars,
      goldBars: goldSeries.bars,
      assetSource: assetSeries.source,
      goldSource: goldSeries.source,
    });
  }
}
