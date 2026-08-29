import { analyzeCovarianceRisk } from '../../client/src/features/paper-trading/covariance-risk';
import { buildEventStudy } from '../../client/src/features/research-workspace/event-study';
import type { EarningsFeed, MarketChartPoint, MarketSymbol } from '../../shared/market-research.interface';

function closesToSeries(closes: number[]): MarketChartPoint[] {
  return closes.map((close, index) => ({
    date: `2024-${String((index % 12) + 1).padStart(2, '0')}-01`,
    open: close,
    high: close * 1.01,
    low: close * 0.99,
    close,
    volume: 1_000_000,
  }));
}

describe('covariance risk and event study', () => {
  it('estimates portfolio vol and risk contributions', () => {
    const mk = (symbol: MarketSymbol, start: number, drift: number) => {
      const closes = [start];
      for (let i = 1; i < 90; i += 1) closes.push(closes[i - 1] * (1 + drift + (i % 7 === 0 ? -0.01 : 0.002)));
      return {
        symbol,
        name: symbol,
        weightPercent: symbol === 'CSI300' ? 50 : 30,
        closes,
        mark: {
          symbol,
          name: symbol,
          price: closes.at(-1)!,
          date: '2026-07-23',
          provider: 'eastmoney',
        },
      };
    };
    const report = analyzeCovarianceRisk([
      mk('CSI300', 100, 0.0005),
      mk('GOLD_ETF', 100, 0.0002),
      mk('SSE50', 100, 0.0004),
    ]);
    expect(report).toBeTruthy();
    expect(report!.portfolioVolPercent).toBeGreaterThan(0);
    expect(report!.contributions.length).toBe(3);
    const contribSum = report!.contributions.reduce((sum, row) => sum + row.riskContributionPercent, 0);
    expect(contribSum).toBeGreaterThan(90);
  });

  it('builds event windows around filing dates', () => {
    const closes = Array.from({ length: 80 }, (_, index) => 100 + index * 0.2);
    const series = closesToSeries(closes);
    // put a filing date near middle of series
    const filedAt = series[40].date;
    const earnings = {
      symbol: 'CSI300',
      indexLabel: 'test',
      generatedAt: new Date().toISOString(),
      companies: [{
        ticker: 'AAA',
        name: 'A',
        market: 'US',
        status: 'available',
        latestReport: {
          form: '10-K',
          filedAt,
          reportPeriod: null,
          title: 'Annual',
          url: 'https://example.test',
          source: 'SEC',
        },
        officialUrl: 'https://example.test',
        disclosureUrl: 'https://example.test',
        message: 'ok',
      }],
      availableCount: 1,
      publicLinkCount: 0,
      disclosure: 'test',
      autoRefresh: {
        enabled: true,
        intervalMinutes: 10,
        nextRefreshAt: new Date().toISOString(),
        sourceMode: 'public_filings_and_official_links',
      },
    } as EarningsFeed;

    const study = buildEventStudy(series, earnings);
    expect(study.eventCount).toBe(1);
    expect(study.buckets.length).toBe(3);
  });
});
