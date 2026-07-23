export type MarketSymbol =
  | 'CSI300'
  | 'GOLD_ETF'
  | 'CSI500'
  | 'SSE50'
  | 'SP500_QDII'
  | 'NASDAQ100_QDII'
  | 'HANGSENG_INDEX'
  | 'HSTECH_QDII'
  | 'DOW_JONES'
  | 'DOW30_QDII';

export type StrategyId =
  | 'buy_hold'
  | 'sma_20_60'
  | 'sma_50_200'
  | 'monthly_50_30_20'
  | 'industry_top2_6m_sma120';

export type ValidationStatus = 'pass' | 'warning' | 'fail';

export interface AssetDefinition {
  symbol: MarketSymbol;
  name: string;
  market: string;
  assetType: 'index' | 'etf';
  currency: 'CNY' | 'HKD' | 'USD';
  eastmoneySecId: string;
  yahooSymbol: string;
  description: string;
}

export interface PriceBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  amount: number | null;
}

export interface DataSourceInfo {
  provider: 'eastmoney' | 'yahoo' | 'snapshot';
  providerLabel: string;
  fetchedAt: string;
  adjusted: boolean;
  timezone: 'Asia/Shanghai';
  sourceUrl: string;
  usageNote: string;
}

export interface MarketSnapshot {
  symbol: MarketSymbol;
  name: string;
  date: string | null;
  fetchedAt: string | null;
  close: number | null;
  dailyChangePercent: number | null;
  twentyDayChangePercent: number | null;
  oneYearChangePercent: number | null;
  provider: string | null;
  sourceUrl: string | null;
  status: 'available' | 'unavailable';
  message?: string;
}

export interface MarketOverview {
  generatedAt: string;
  snapshots: MarketSnapshot[];
  disclosure: string;
  autoRefresh: {
    enabled: boolean;
    intervalMinutes: number;
    nextRefreshAt: string;
    sourceMode: 'public_daily';
  };
}

export type DataFeedCategory =
  | 'market_microstructure'
  | 'licensed_research'
  | 'alternative_data'
  | 'institutional_flow';

export type DataFeedStatus =
  | 'configured'
  | 'public_source'
  | 'license_required'
  | 'private_unavailable';

export interface DataFeedConnector {
  id: string;
  category: DataFeedCategory;
  name: string;
  provider: string;
  status: DataFeedStatus;
  access: 'public' | 'licensed' | 'private';
  frequency: string;
  coverage: string;
  sourceUrl: string;
  integrationNote: string;
  requiredConfigCount: number;
  signalReady: boolean;
}

export interface DataCoverage {
  generatedAt: string;
  feeds: DataFeedConnector[];
  summary: {
    configured: number;
    publicSources: number;
    licenseRequired: number;
    privateUnavailable: number;
  };
  guardrails: string[];
}

export type IntelligenceCategory =
  | 'geopolitical'
  | 'monetary_policy'
  | 'regulation'
  | 'supply_chain'
  | 'company'
  | 'market';

export type IntelligenceImpact = 'critical' | 'high' | 'medium';

export interface IntelligenceItem {
  id: string;
  title: string;
  summary: string;
  url: string;
  source: string;
  sourceType: 'official' | 'regulatory' | 'news_index';
  publishedAt: string;
  fetchedAt: string;
  category: IntelligenceCategory;
  impact: IntelligenceImpact;
  entities: string[];
  matchedTerms: string[];
}

export interface IntelligenceSourceStatus {
  id: string;
  name: string;
  status: 'available' | 'unavailable';
  fetchedAt: string;
  itemCount: number;
  message?: string;
}

export interface MarketIntelligenceFeed {
  generatedAt: string;
  items: IntelligenceItem[];
  sources: IntelligenceSourceStatus[];
  trackedEntities: string[];
  disclosure: string;
  autoRefresh: {
    enabled: boolean;
    serverIntervalMinutes: number;
    clientPollSeconds: number;
    nextServerRefreshAt: string;
    sourceMode: 'near_real_time_public';
  };
}

export interface EarningsReport {
  form: '10-K' | '10-Q' | '8-K';
  filedAt: string;
  reportPeriod: string | null;
  title: string;
  url: string;
  source: string;
}

export interface EarningsCompany {
  ticker: string;
  name: string;
  market: string;
  status: 'available' | 'public_link' | 'unavailable';
  latestReport: EarningsReport | null;
  officialUrl: string;
  disclosureUrl: string;
  message: string;
}

export interface EarningsFeed {
  symbol: MarketSymbol;
  indexLabel: string;
  generatedAt: string;
  companies: EarningsCompany[];
  availableCount: number;
  publicLinkCount: number;
  disclosure: string;
  autoRefresh: {
    enabled: boolean;
    intervalMinutes: number;
    nextRefreshAt: string;
    sourceMode: 'public_filings_and_official_links';
  };
}

export interface BacktestRequest {
  symbol: MarketSymbol;
  strategy: StrategyId;
  startDate: string;
  endDate: string;
  initialCapital: number;
  feeBps: number;
  slippageBps: number;
  cashYieldPercent: number;
}

export interface MetricSet {
  totalReturnPercent: number;
  cagrPercent: number;
  maxDrawdownPercent: number;
  maxDrawdownDays: number;
  maxDrawdownPeakDate: string | null;
  maxDrawdownTroughDate: string | null;
  volatilityPercent: number;
  sharpe: number;
  calmar: number;
  bestDayPercent: number;
  worstDayPercent: number;
  positiveDayPercent: number;
  tradingDays: number;
}

export interface PhaseMetrics {
  full: MetricSet;
  research: MetricSet;
  outOfSample: MetricSet;
}

export interface BenchmarkResult {
  id: 'asset' | 'gold' | 'cash' | 'sector_equal_weight';
  label: string;
  metrics: PhaseMetrics;
}

export interface RotationPoolMember {
  code: string;
  name: string;
  sector: string;
  firstDate: string;
  lastDate: string;
  observations: number;
  sourceUrl: string;
}

export interface RotationRankingItem {
  rank: number;
  code: string;
  name: string;
  sector: string;
  momentumPercent: number;
  selected: boolean;
}

export interface RotationRebalanceSnapshot {
  signalDate: string;
  executionDate: string;
  riskOn: boolean;
  marketClose: number;
  marketSma: number;
  selectedCodes: string[];
}

export interface RotationAnalysis {
  model: 'industry_top2_6m_sma120';
  poolSelectionRule: string;
  momentumLookbackDays: number;
  marketSmaDays: number;
  selectedCount: number;
  latestSignalDate: string | null;
  latestExecutionDate: string | null;
  latestRiskOn: boolean | null;
  latestMarketClose: number | null;
  latestMarketSma: number | null;
  latestRanking: RotationRankingItem[];
  pool: RotationPoolMember[];
  recentRebalances: RotationRebalanceSnapshot[];
  rebalanceCount: number;
  cashRebalanceCount: number;
  warnings: string[];
}

export interface EquityPoint {
  date: string;
  strategyValue: number;
  assetBenchmarkValue: number;
  goldBenchmarkValue: number;
  cashBenchmarkValue: number;
  sectorEqualWeightValue?: number;
  positionPercent: number;
  drawdownPercent: number;
  phase: 'research' | 'out_of_sample';
}

export interface TradeRecord {
  date: string;
  signalDate: string;
  action: 'buy' | 'sell' | 'rebalance';
  price: number;
  positionBeforePercent: number;
  positionAfterPercent: number;
  turnoverPercent: number;
  estimatedCost: number;
  reason: string;
}

export interface SensitivityResult {
  label: string;
  shortWindow: number;
  longWindow: number;
  outOfSampleCagrPercent: number;
  outOfSampleReturnPercent: number;
  outOfSampleMaxDrawdownPercent: number;
  selected: boolean;
}

export interface ValidationCheck {
  name: string;
  status: ValidationStatus;
  detail: string;
}

export interface CommitteeView {
  role: string;
  stance: 'support' | 'challenge' | 'neutral';
  conclusion: string;
  evidence: string;
}

export interface StressTestResult {
  name: string;
  kind: 'hypothetical';
  estimatedLossPercent: number;
  estimatedLossAmount: number;
  assumptions: string;
}

export interface FactorObservation {
  id: string;
  label: string;
  value: number | null;
  unit: string;
  status: 'support' | 'challenge' | 'neutral';
  interpretation: string;
}

export interface FactorTest {
  id: string;
  label: string;
  lookbackDays: number;
  forwardDays: number;
  positiveObservations: number;
  negativeObservations: number;
  positiveAverageForwardReturnPercent: number;
  negativeAverageForwardReturnPercent: number;
  advantagePercent: number;
  warning: string;
}

export interface FactorAnalysis {
  asOf: string;
  method: string;
  observations: FactorObservation[];
  tests: FactorTest[];
  decomposition: {
    averageInvestedPercent: number;
    averageCashPercent: number;
    estimatedCostPercent: number;
  };
  warnings: string[];
}

export interface ResearchWorkflowStage {
  id: string;
  role: string;
  title: string;
  status: 'complete' | 'warning' | 'blocked';
  summary: string;
  evidence: string[];
}

export interface ResearchWorkflow {
  framework: 'trading_agents_inspired';
  generatedAt: string;
  stages: ResearchWorkflowStage[];
  debate: {
    bull: string;
    bear: string;
    judge: string;
  };
  portfolioDecision: {
    action: 'continue_research' | 'simulation_only' | 'reject';
    label: string;
    confidencePercent: number;
    rationale: string;
    invalidation: string;
  };
  memory: {
    keyLessons: string[];
    nextReview: string;
  };
}

export interface MarketChartPoint {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface BacktestResult {
  runId: string;
  generatedAt: string;
  request: BacktestRequest;
  asset: AssetDefinition;
  strategy: {
    id: StrategyId;
    name: string;
    description: string;
    parameters: Record<string, number | string>;
  };
  data: {
    requestedStartDate: string;
    requestedEndDate: string;
    actualStartDate: string;
    actualEndDate: string;
    tradingDays: number;
    splitDate: string;
    researchDays: number;
    outOfSampleDays: number;
    primary: DataSourceInfo;
    goldBenchmark: DataSourceInfo;
    qualityWarnings: string[];
  };
  metrics: PhaseMetrics;
  benchmarks: BenchmarkResult[];
  comparison: {
    versusAssetOosCagrPercent: number;
    versusGoldOosCagrPercent: number;
    versusCashOosCagrPercent: number;
    bestSimpleBenchmark: string;
    honestConclusion: string;
  };
  execution: {
    signalRule: string;
    executionRule: string;
    feeBps: number;
    slippageBps: number;
    tradeCount: number;
    totalTurnoverPercent: number;
    estimatedTotalCost: number;
  };
  curve: EquityPoint[];
  priceSeries: MarketChartPoint[];
  rotationAnalysis?: RotationAnalysis;
  factorAnalysis: FactorAnalysis;
  researchWorkflow: ResearchWorkflow;
  trades: TradeRecord[];
  sensitivity: SensitivityResult[];
  validation: ValidationCheck[];
  committee: CommitteeView[];
  stressTests: StressTestResult[];
  verdict: {
    level: 'observe' | 'insufficient' | 'reject';
    title: string;
    detail: string;
    realMoneyAllowed: false;
  };
  methodology: string[];
  disclosures: string[];
}
