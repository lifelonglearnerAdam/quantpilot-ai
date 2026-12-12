import { runBacktestEngine } from '../../server/modules/market-research/backtest-engine';
import { INDUSTRY_ETF_POOL, MARKET_SYMBOLS } from '../../server/modules/market-research/asset-catalog';
import { buildDataCoverage } from '../../server/modules/market-research/data-coverage';
import {
  MarketDataService,
  parseEastmoneyKlines,
  parseSnapshotCsv,
} from '../../server/modules/market-research/market-data.service';
import { MarketIntelligenceService, parseFeedDocument } from '../../server/modules/market-research/market-intelligence.service';
import { EarningsFeedService } from '../../server/modules/market-research/earnings-feed.service';
import type {
  BacktestRequest,
  DataSourceInfo,
  PriceBar,
} from '../../shared/market-research.interface';

function tradingDates(count: number) {
  const dates: string[] = [];
  const date = new Date('2016-01-04T00:00:00Z');
  while (dates.length < count) {
    const day = date.getUTCDay();
    if (day !== 0 && day !== 6) dates.push(date.toISOString().slice(0, 10));
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return dates;
}

function makeBars(count: number, dailyDrift: number, wave = 0.012): PriceBar[] {
  let close = 100;
  return tradingDates(count).map((date, index) => {
    const dailyReturn = dailyDrift + Math.sin(index / 19) * wave + (index % 310 === 0 && index > 0 ? -0.12 : 0);
    const open = close;
    close = Math.max(8, close * (1 + dailyReturn));
    return {
      date,
      open,
      high: Math.max(open, close) * 1.006,
      low: Math.min(open, close) * 0.994,
      close,
      volume: 1_000_000 + index,
      amount: 100_000_000 + index,
    };
  });
}

const source: DataSourceInfo = {
  provider: 'eastmoney',
  providerLabel: '东方财富公开行情',
  fetchedAt: '2026-07-17T00:00:00.000Z',
  adjusted: true,
  timezone: 'Asia/Shanghai',
  sourceUrl: 'https://example.test/public-data',
  usageNote: 'test',
};

const request: BacktestRequest = {
  symbol: 'CSI300',
  strategy: 'sma_20_60',
  startDate: '2016-01-01',
  endDate: '2026-07-17',
  initialCapital: 100_000,
  feeBps: 10,
  slippageBps: 5,
  cashYieldPercent: 2,
};

describe('market research engine', () => {
  const assetBars = makeBars(1_200, 0.00015);
  const goldBars = makeBars(1_200, 0.0025, 0);

  it('uses one catalog-derived symbol whitelist for HTTP validation', () => {
    expect(MARKET_SYMBOLS).toEqual([
      'CSI300', 'GOLD_ETF', 'CSI500', 'SSE50', 'SP500_QDII', 'NASDAQ100_QDII',
      'HANGSENG_INDEX', 'HSTECH_QDII', 'DOW_JONES', 'DOW30_QDII',
    ]);
  });

  it('loads Hong Kong and Dow Jones audited snapshots without online access', async () => {
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockRejectedValue(new Error('network blocked'));
    try {
      const data = new MarketDataService();
      for (const symbol of ['HANGSENG_INDEX', 'HSTECH_QDII', 'DOW_JONES', 'DOW30_QDII'] as const) {
        const series = await data.history(symbol, '2020-01-01', '2026-07-20');
        expect(series.source.provider).toBe('snapshot');
        expect(series.bars.length).toBeGreaterThan(100);
        expect(series.bars.at(-1)?.date).toBe(symbol === 'DOW_JONES' ? '2026-07-17' : '2026-07-20');
      }
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('reports licensed feed readiness without exposing API key values', () => {
    const coverage = buildDataCoverage({ DATABENTO_API_KEY: 'do-not-leak' });
    expect(coverage.feeds.find((feed) => feed.id === 'databento-mbo')?.status).toBe('configured');
    expect(coverage.feeds.find((feed) => feed.id === 'databento-mbo')?.signalReady).toBe(false);
    expect(coverage.feeds.find((feed) => feed.id === 'finnhub-transcripts')?.status).toBe('license_required');
    expect(coverage.feeds.find((feed) => feed.id === 'broker-private-order-flow')?.status).toBe('private_unavailable');
    expect(JSON.stringify(coverage)).not.toContain('do-not-leak');
  });

  it('parses RSS and Atom news with a structured XML parser', () => {
    const rss = parseFeedDocument('<?xml version="1.0"?><rss><channel><item><title>War risk moves markets</title><link>https://example.test/rss</link><description>Public summary</description><pubDate>Sun, 19 Jul 2026 12:00:00 GMT</pubDate></item></channel></rss>');
    const atom = parseFeedDocument('<?xml version="1.0"?><feed><entry><title>NVIDIA files an update</title><link rel="alternate" href="https://example.test/atom"/><summary>Regulatory filing</summary><updated>2026-07-19T12:01:00Z</updated></entry></feed>');
    expect(rss[0]).toMatchObject({ title: 'War risk moves markets', url: 'https://example.test/rss' });
    expect(atom[0]).toMatchObject({ title: 'NVIDIA files an update', url: 'https://example.test/atom' });
  });

  it('aggregates public intelligence and classifies major events without paid full text', async () => {
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockImplementation(async (input: string | URL | Request) => {
      const url = String(input);
      const text = url.includes('gdeltproject')
        ? JSON.stringify({ articles: [{ title: 'Sanctions and missile attack raise oil price risk', url: 'https://example.test/event', seendate: '20260719T120000Z' }] })
        : '<?xml version="1.0"?><rss><channel><item><title>Microsoft earnings guidance update</title><link>https://example.test/company</link><description>Official public summary</description><pubDate>Sun, 19 Jul 2026 12:00:00 GMT</pubDate></item></channel></rss>';
      return { ok: true, status: 200, text: async () => text } as unknown as Response;
    });
    jest.useFakeTimers({ now: Date.parse('2026-07-19T12:30:00Z') });
    const service = new MarketIntelligenceService();
    try {
      const feed = await service.getFeed(true);
      expect(feed.items.some((item) => item.impact === 'critical')).toBe(true);
      expect(feed.items.some((item) => item.entities.includes('Microsoft'))).toBe(true);
      expect(feed.autoRefresh.clientPollSeconds).toBe(60);
      expect(feed.sources.every((sourceStatus) => sourceStatus.status === 'available')).toBe(true);
      expect(feed.items).toHaveLength(2);
      expect(await service.getFeed(true)).toBe(feed);
      jest.setSystemTime(Date.parse('2026-08-19T12:30:00Z'));
      expect((await service.getFeed(true)).items).toHaveLength(0);
    } finally {
      service.onModuleDestroy();
      jest.useRealTimers();
      global.fetch = originalFetch;
    }
  });

  it('maps each index to company filings and keeps Hong Kong disclosures on official links', async () => {
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ filings: { recent: { form: ['10-Q'], filingDate: ['2026-07-18'], reportDate: ['2026-06-30'], accessionNumber: ['0000000000-26-000001'], primaryDocument: ['quarterly.htm'] } } }),
    } as unknown as Response);
    try {
      const service = new EarningsFeedService();
      const usFeed = await service.getFeed('NASDAQ100_QDII', true);
      expect(usFeed.companies).toHaveLength(10);
      expect(usFeed.availableCount).toBe(10);
      expect(usFeed.companies[0].latestReport?.form).toBe('10-Q');
      const hkFeed = await service.getFeed('HSTECH_QDII', true);
      expect(hkFeed.companies).toHaveLength(7);
      expect(hkFeed.publicLinkCount).toBe(7);
      expect(hkFeed.companies[0].latestReport).toBeNull();
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('parses Eastmoney daily rows into auditable OHLCV bars', () => {
    const bars = parseEastmoneyKlines([
      '2026-07-17,4661.62,4529.10,4663.53,4492.09,302629886,920822412822.00,3.65,-3.60,-169.33,0.90',
      'invalid,row',
    ]);
    expect(bars).toEqual([{
      date: '2026-07-17',
      open: 4661.62,
      close: 4529.1,
      high: 4663.53,
      low: 4492.09,
      volume: 302629886,
      amount: 920822412822,
    }]);
  });

  it('rejects malformed snapshot headers and parses the locked CSV shape', () => {
    expect(parseSnapshotCsv('bad,header\n2026-07-17,1,1,1,1,1,1\n')).toEqual([]);
    expect(parseSnapshotCsv('date,open,close,high,low,volume,amount\n2026-07-17,1,2,3,0.5,100,200\n')).toEqual([{
      date: '2026-07-17',
      open: 1,
      close: 2,
      high: 3,
      low: 0.5,
      volume: 100,
      amount: 200,
    }]);
  });

  it('falls back to a hash-verified public snapshot when cloud egress is unavailable', async () => {
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockRejectedValue(new Error('network blocked'));
    try {
      const series = await new MarketDataService().history('CSI300', '2016-01-01', '2026-07-17');
      expect(series.source.provider).toBe('snapshot');
      expect(series.source.providerLabel).toContain('快照');
      expect(series.source.usageNote).toContain('不代表实时价格');
      expect(series.bars.length).toBeGreaterThan(2_000);
      expect(series.bars[0].date >= '2016-01-01').toBe(true);
      expect(series.bars.at(-1)?.date).toBe('2026-07-17');
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('delays SMA executions and reserves the final 30% for out-of-sample testing', () => {
    const result = runBacktestEngine({ request, assetBars, goldBars, assetSource: source, goldSource: source });
    const nonInitialTrades = result.trades.filter((trade) => trade.signalDate !== trade.date);
    expect(nonInitialTrades.length).toBeGreaterThan(0);
    expect(nonInitialTrades.every((trade) => trade.signalDate < trade.date)).toBe(true);
    expect(result.data.outOfSampleDays / result.data.tradingDays).toBeGreaterThan(0.29);
    expect(result.data.outOfSampleDays / result.data.tradingDays).toBeLessThan(0.31);
    expect(result.validation.find((check) => check.name === '未来数据隔离')?.status).toBe('pass');
    expect(result.sensitivity).toHaveLength(3);
    expect(result.priceSeries.length).toBe(assetBars.length);
    expect(result.priceSeries.at(-1)?.date).toBe(assetBars.at(-1)?.date);
    expect(result.factorAnalysis.observations.map((factor) => factor.id)).toEqual(expect.arrayContaining(['momentum20', 'trend200', 'volatility20', 'liquidity20']));
    expect(result.factorAnalysis.tests.every((test) => test.positiveObservations + test.negativeObservations > 0)).toBe(true);
  });

  it('keeps the gold comparison honest when the strategy underperforms', () => {
    const result = runBacktestEngine({ request, assetBars, goldBars, assetSource: source, goldSource: source });
    expect(result.comparison.versusGoldOosCagrPercent).toBeLessThan(0);
    expect(result.comparison.honestConclusion).toContain('黄金');
    expect(result.verdict.realMoneyAllowed).toBe(false);
  });

  it('transaction costs reduce a buy-and-hold result', () => {
    const zeroCost = runBacktestEngine({
      request: { ...request, strategy: 'buy_hold', feeBps: 0, slippageBps: 0 },
      assetBars,
      goldBars,
      assetSource: source,
      goldSource: source,
    });
    const withCost = runBacktestEngine({
      request: { ...request, strategy: 'buy_hold', feeBps: 50, slippageBps: 50 },
      assetBars,
      goldBars,
      assetSource: source,
      goldSource: source,
    });
    expect(withCost.metrics.full.totalReturnPercent).toBeLessThan(zeroCost.metrics.full.totalReturnPercent);
    expect(withCost.execution.estimatedTotalCost).toBeGreaterThan(0);
  });

  it('reports the exact peak and trough dates for maximum drawdown', () => {
    const dates = tradingDates(300);
    const knownBars = dates.map((date, index): PriceBar => {
      const close = index <= 99
        ? 100 + index
        : index <= 149
          ? 199 - (index - 99)
          : 149 + (index - 149);
      return { date, open: close, high: close, low: close, close, volume: 1_000_000, amount: 100_000_000 };
    });
    const result = runBacktestEngine({
      request: { ...request, symbol: 'SP500_QDII', strategy: 'buy_hold', feeBps: 0, slippageBps: 0 },
      assetBars: knownBars,
      goldBars: knownBars,
      assetSource: source,
      goldSource: source,
    });
    expect(result.metrics.full.maxDrawdownPeakDate).toBe(dates[99]);
    expect(result.metrics.full.maxDrawdownTroughDate).toBe(dates[149]);
    expect(result.metrics.full.maxDrawdownPercent).toBeCloseTo((1 - 149 / 199) * 100, 2);
  });

  it('reconciles the locked QDII drawdowns with their adjusted close series', async () => {
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockRejectedValue(new Error('network blocked'));
    try {
      const data = new MarketDataService();
      const gold = await data.history('GOLD_ETF', '2016-01-01', '2026-07-17');
      const cases = [
        { symbol: 'SP500_QDII' as const, start: '2023-04-04', expected: 21.15, peak: '2025-01-24', trough: '2025-04-07' },
        { symbol: 'NASDAQ100_QDII' as const, start: '2016-01-01', expected: 28.49, peak: '2020-02-13', trough: '2020-03-18' },
      ];
      for (const item of cases) {
        const asset = await data.history(item.symbol, item.start, '2026-07-17');
        const result = runBacktestEngine({
          request: { ...request, symbol: item.symbol, strategy: 'buy_hold', startDate: item.start, feeBps: 0, slippageBps: 0 },
          assetBars: asset.bars,
          goldBars: gold.bars,
          assetSource: asset.source,
          goldSource: gold.source,
        });
        expect(result.metrics.full.maxDrawdownPercent).toBe(item.expected);
        expect(result.metrics.full.maxDrawdownPeakDate).toBe(item.peak);
        expect(result.metrics.full.maxDrawdownTroughDate).toBe(item.trough);
        expect(result.metrics.full.maxDrawdownPercent).toBe(result.benchmarks[0].metrics.full.maxDrawdownPercent);
      }
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('reconciles Hong Kong and Dow Jones drawdowns with their audited series', async () => {
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockRejectedValue(new Error('network blocked'));
    try {
      const data = new MarketDataService();
      const gold = await data.history('GOLD_ETF', '2012-01-01', '2026-07-20');
      const cases = [
        { symbol: 'HANGSENG_INDEX' as const, start: '2012-01-03', expected: 55.7, peak: '2018-01-26', trough: '2022-10-31' },
        { symbol: 'HSTECH_QDII' as const, start: '2021-05-25', expected: 61.96, peak: '2021-06-28', trough: '2022-10-28' },
        { symbol: 'DOW_JONES' as const, start: '2012-01-03', expected: 37.09, peak: '2020-02-12', trough: '2020-03-23' },
        { symbol: 'DOW30_QDII' as const, start: '2024-02-02', expected: 20.46, peak: '2024-12-18', trough: '2025-04-07' },
      ];
      for (const item of cases) {
        const asset = await data.history(item.symbol, item.start, '2026-07-20');
        const result = runBacktestEngine({
          request: { ...request, symbol: item.symbol, strategy: 'buy_hold', startDate: item.start, endDate: '2026-07-20', feeBps: 0, slippageBps: 0 },
          assetBars: asset.bars,
          goldBars: gold.bars,
          assetSource: asset.source,
          goldSource: gold.source,
        });
        expect(result.metrics.full.maxDrawdownPercent).toBe(item.expected);
        expect(result.metrics.full.maxDrawdownPeakDate).toBe(item.peak);
        expect(result.metrics.full.maxDrawdownTroughDate).toBe(item.trough);
      }
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('runs a real multi-asset monthly rebalance ledger without non-finite values', () => {
    const result = runBacktestEngine({
      request: { ...request, strategy: 'monthly_50_30_20' },
      assetBars,
      goldBars,
      assetSource: source,
      goldSource: source,
    });
    expect(result.trades.length).toBeGreaterThan(30);
    expect(result.trades.every((trade) => trade.action === 'rebalance')).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/NaN|Infinity/);
    expect(result.curve.at(-1)?.strategyValue).toBeGreaterThan(0);
  });

  it('backtests the ten-industry top-two rotation with month-end signals and a sector control', () => {
    const rotationSeries = INDUSTRY_ETF_POOL.map((definition, index) => ({
      definition,
      bars: makeBars(1_200, 0.00005 + index * 0.00003, 0),
      source,
    }));
    const result = runBacktestEngine({
      request: { ...request, strategy: 'industry_top2_6m_sma120' },
      assetBars,
      goldBars,
      assetSource: source,
      goldSource: source,
      rotationSeries,
    });
    expect(result.rotationAnalysis?.latestRanking).toHaveLength(10);
    expect(result.rotationAnalysis?.selectedCount).toBe(2);
    expect(result.rotationAnalysis?.rebalanceCount).toBeGreaterThan(20);
    expect(result.rotationAnalysis?.recentRebalances.every((rebalance) => rebalance.signalDate < rebalance.executionDate)).toBe(true);
    expect(result.trades.filter((trade) => trade.action === 'rebalance').every((trade) => trade.signalDate < trade.date)).toBe(true);
    expect(result.benchmarks.find((benchmark) => benchmark.id === 'sector_equal_weight')).toBeDefined();
    expect(result.curve.every((point) => Number.isFinite(point.strategyValue))).toBe(true);
  });

  it('forces cross-border QDII diagnostics to fail closed without time-aligned IOPV', () => {
    const result = runBacktestEngine({
      request: { ...request, symbol: 'SP500_QDII', strategy: 'buy_hold' },
      assetBars,
      goldBars,
      assetSource: source,
      goldSource: source,
    });
    expect(result.validation.find((check) => check.name.includes('IOPV'))?.status).toBe('fail');
    expect(result.data.qualityWarnings.join('')).toContain('纯价格诊断');
    expect(result.verdict.level).toBe('reject');
    expect(result.verdict.realMoneyAllowed).toBe(false);
  });

  it('applies the same QDII gate to Hong Kong and Dow Jones ETF proxies', () => {
    for (const symbol of ['HSTECH_QDII', 'DOW30_QDII'] as const) {
      const result = runBacktestEngine({
        request: { ...request, symbol, strategy: 'buy_hold' },
        assetBars,
        goldBars,
        assetSource: source,
        goldSource: source,
      });
      expect(result.validation.find((check) => check.name.includes('IOPV'))?.status).toBe('fail');
      expect(result.verdict.level).toBe('reject');
    }
  });

  it('marks direct Hang Seng and Dow Jones index curves as non-tradable diagnostics', () => {
    for (const symbol of ['HANGSENG_INDEX', 'DOW_JONES'] as const) {
      const result = runBacktestEngine({
        request: { ...request, symbol, strategy: 'buy_hold' },
        assetBars,
        goldBars,
        assetSource: source,
        goldSource: source,
      });
      expect(result.validation.find((check) => check.name === '指数可交易性')?.status).toBe('warning');
      expect(result.data.qualityWarnings.join('')).toContain('不可直接交易');
      expect(result.verdict.realMoneyAllowed).toBe(false);
    }
  });
});
