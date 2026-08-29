import { BadRequestException, Injectable } from '@nestjs/common';

import type {
  BacktestRequest,
  StrategyComparisonReport,
  StrategyComparisonRow,
  StrategyId,
} from '@shared/market-research.interface';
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

  async compareStrategies(input: {
    symbol: BacktestRequest['symbol'];
    startDate: string;
    endDate: string;
    initialCapital?: number;
    feeBps?: number;
    slippageBps?: number;
    cashYieldPercent?: number;
    strategies?: StrategyId[];
  }): Promise<StrategyComparisonReport> {
    const strategies = (input.strategies?.length
      ? input.strategies
      : (Object.keys(STRATEGIES) as StrategyId[])
    ).filter((strategy) => {
      if (strategy === 'industry_top2_6m_sma120') return input.symbol === 'CSI300';
      return Boolean(STRATEGIES[strategy]);
    });
    if (!strategies.length) throw new BadRequestException('没有可比较的策略');

    const rows: StrategyComparisonRow[] = [];
    for (const strategy of strategies) {
      const result = await this.backtest({
        symbol: input.symbol,
        strategy,
        startDate: input.startDate,
        endDate: input.endDate,
        initialCapital: input.initialCapital ?? 100_000,
        feeBps: input.feeBps ?? 10,
        slippageBps: input.slippageBps ?? 5,
        cashYieldPercent: input.cashYieldPercent ?? 2,
      });
      rows.push({
        strategyId: strategy,
        strategyName: result.strategy.name,
        outOfSampleCagrPercent: result.metrics.outOfSample.cagrPercent,
        outOfSampleMaxDrawdownPercent: result.metrics.outOfSample.maxDrawdownPercent,
        outOfSampleSharpe: result.metrics.outOfSample.sharpe,
        versusAssetOosCagrPercent: result.comparison.versusAssetOosCagrPercent,
        versusGoldOosCagrPercent: result.comparison.versusGoldOosCagrPercent,
        walkForwardPassRatePercent: result.walkForward.passRatePercent,
        historicalVar95Percent: result.riskAnalytics.historicalVar95Percent,
        verdictLevel: result.verdict.level,
        verdictTitle: result.verdict.title,
      });
    }

    const bestByOosCagr = [...rows].sort((a, b) => b.outOfSampleCagrPercent - a.outOfSampleCagrPercent)[0]?.strategyName ?? '—';
    const bestByRiskAdjusted = [...rows]
      .sort((a, b) => (b.outOfSampleSharpe - a.outOfSampleSharpe) || (b.outOfSampleCagrPercent - a.outOfSampleCagrPercent))[0]
      ?.strategyName ?? '—';

    return {
      generatedAt: new Date().toISOString(),
      symbol: input.symbol,
      startDate: input.startDate,
      endDate: input.endDate,
      rows,
      bestByOosCagr,
      bestByRiskAdjusted,
      disclosure: '同一标的、同一区间、同一成本参数下的固定策略对照；不会自动挑选收益最高参数，也不构成投资建议。',
    };
  }
}
