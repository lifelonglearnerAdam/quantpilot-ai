import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BrainCircuit,
  CalendarRange,
  CheckCircle2,
  CircleDollarSign,
  Clock3,
  ClipboardCheck,
  Database,
  ExternalLink,
  FileText,
  FileWarning,
  FlaskConical,
  Gauge,
  Globe2,
  Landmark,
  LineChart,
  ListChecks,
  LoaderCircle,
  LockKeyhole,
  PauseCircle,
  PlayCircle,
  Radar,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  TableProperties,
  Target,
  TrendingDown,
  TrendingUp,
  WalletCards,
  Workflow,
  Zap,
} from 'lucide-react';

import type { ResearchCatalog } from '@client/src/api/market-research';
import { etfAuditResult } from '@client/src/features/research-workspace/etf-audit-result';
import CrossBorderSection from '@client/src/features/research-workspace/CrossBorderSection';
import { calculateMarketReferenceLevels, filterPriceSeriesByRange, MARKET_PRICE_RANGES, type MarketPriceRange } from '@client/src/features/research-workspace/price-range';
import { formatCurrency } from '@client/src/features/starter-lab/simulation';
import type { ExperienceMode, SandboxSettings } from '@client/src/features/starter-lab/types';
import type {
  BacktestRequest,
  BacktestResult,
  DataCoverage,
  DataFeedCategory,
  DataFeedConnector,
  EarningsFeed,
  FactorObservation,
  IntelligenceCategory,
  MarketIntelligenceFeed,
  MarketOverview,
  MetricSet,
  ValidationStatus,
} from '@shared/market-research.interface';
import './research-workspace.css';
import './event-search.css';
import { searchEvents } from './event-search';

const LightChart = lazy(() => import('./LightChart'));

export type WorkspaceSection =
  | 'dashboard'
  | 'market'
  | 'committee'
  | 'research'
  | 'etf-audit'
  | 'cross-border'
  | 'portfolio'
  | 'risk'
  | 'execution'
  | 'learn';

interface ResearchWorkspaceProps {
  section: WorkspaceSection;
  mode: ExperienceMode;
  result: BacktestResult | null;
  overview: MarketOverview | null;
  dataCoverage: DataCoverage | null;
  intelligence: MarketIntelligenceFeed | null;
  intelligenceLoading: boolean;
  earnings: EarningsFeed | null;
  earningsLoading: boolean;
  catalog: ResearchCatalog | null;
  request: BacktestRequest;
  loading: boolean;
  overviewLoading: boolean;
  error: string | null;
  onRequestChange: (next: BacktestRequest) => void;
  onRun: (override?: BacktestRequest) => Promise<void>;
  onRefreshOverview: () => Promise<void>;
  onRefreshIntelligence: (forceRefresh?: boolean) => Promise<void>;
  onRefreshEarnings: (symbol: BacktestRequest['symbol'], forceRefresh?: boolean) => Promise<void>;
  onNavigate: (section: WorkspaceSection) => void;
  sandbox: SandboxSettings;
  sandboxSaving: boolean;
  onSandboxChange: (next: SandboxSettings) => Promise<void>;
  learningContent: ReactNode;
}

const fallbackAssets: ResearchCatalog['assets'] = [
  { symbol: 'CSI300', name: '沪深300 ETF（510300）', market: '上海证券交易所', assetType: 'etf', currency: 'CNY', description: '可交易的大盘宽基ETF。' },
  { symbol: 'GOLD_ETF', name: '黄金 ETF（518880）', market: '上海证券交易所', assetType: 'etf', currency: 'CNY', description: '人民币黄金公开基准。' },
  { symbol: 'CSI500', name: '中证500 ETF（510500）', market: '上海证券交易所', assetType: 'etf', currency: 'CNY', description: '可交易的中盘宽基ETF。' },
  { symbol: 'SSE50', name: '上证50 ETF（510050）', market: '上海证券交易所', assetType: 'etf', currency: 'CNY', description: '可交易的大盘蓝筹ETF。' },
  { symbol: 'SP500_QDII', name: '标普500 QDII ETF（513650）', market: '上海证券交易所', assetType: 'etf', currency: 'CNY', description: '跨境ETF；严格溢价门禁未通过。' },
  { symbol: 'NASDAQ100_QDII', name: '纳指100 QDII ETF（513100）', market: '上海证券交易所', assetType: 'etf', currency: 'CNY', description: '跨境ETF；严格溢价门禁未通过。' },
  { symbol: 'HANGSENG_INDEX', name: '恒生指数（HSI）', market: '香港交易所指数', assetType: 'index', currency: 'HKD', description: '港股市场指数诊断，不是可直接买入的产品。' },
  { symbol: 'HSTECH_QDII', name: '恒生科技 ETF（513180）', market: '上海证券交易所', assetType: 'etf', currency: 'CNY', description: '港股科技 QDII 代理，需考虑汇率与溢价。' },
  { symbol: 'DOW_JONES', name: '道琼斯工业平均指数（DJIA）', market: '美国市场指数', assetType: 'index', currency: 'USD', description: '美国市场指数诊断，不是可直接买入的产品。' },
  { symbol: 'DOW30_QDII', name: '道琼斯 ETF（513400）', market: '上海证券交易所', assetType: 'etf', currency: 'CNY', description: '人民币可交易道琼斯 QDII 代理，历史较短。' },
];

const fallbackStrategies: ResearchCatalog['strategies'] = [
  { id: 'buy_hold', name: '买入并持有', description: '一次买入并持有到期末。', parameters: { allocationPercent: 100 } },
  { id: 'sma_20_60', name: '20 / 60 日双均线', description: '固定参数趋势规则。', parameters: { shortWindow: 20, longWindow: 60 } },
  { id: 'sma_50_200', name: '50 / 200 日长期趋势', description: '固定参数长期趋势规则。', parameters: { shortWindow: 50, longWindow: 200 } },
  { id: 'monthly_50_30_20', name: '月度再平衡 50 / 30 / 20', description: '目标资产、黄金与现金的固定配置。', parameters: { asset: 50, gold: 30, cash: 20 } },
  { id: 'industry_top2_6m_sma120', name: '十行业ETF · 6个月动量前2 + 120日风控', description: '月末选择过去126日表现最好的2只；沪深300低于120日均线时空仓。', parameters: { momentumLookbackDays: 126, selectedCount: 2, marketSmaDays: 120 } },
];

type ResearchTemplate = {
  id: string;
  title: string;
  subtitle: string;
  symbol: BacktestRequest['symbol'];
  strategy: BacktestRequest['strategy'];
  startDate: string;
  holding: string;
  frequency: string;
  risk: string;
  tone: string;
};

const researchTemplates: ResearchTemplate[] = [
  {
    id: 'nasdaq-baseline',
    title: '纳指100长期观察',
    subtitle: '先回答长期持有是否已经足够，不主动寻找漂亮参数。',
    symbol: 'NASDAQ100_QDII',
    strategy: 'buy_hold',
    startDate: '2016-01-01',
    holding: '3年以上',
    frequency: '一次建仓',
    risk: 'QDII溢价与汇率',
    tone: 'cyan',
  },
  {
    id: 'sp500-baseline',
    title: '标普500简单基准',
    subtitle: '把复杂策略先和低频持有方案放在同一张成绩单上。',
    symbol: 'SP500_QDII',
    strategy: 'buy_hold',
    startDate: '2023-04-04',
    holding: '3年以上',
    frequency: '一次建仓',
    risk: '溢价、汇率与跟踪误差',
    tone: 'blue',
  },
  {
    id: 'trend-control',
    title: '固定趋势规则',
    subtitle: '20/60日参数预先固定，强制接受样本外与邻域稳定性检查。',
    symbol: 'CSI300',
    strategy: 'sma_20_60',
    startDate: '2016-01-01',
    holding: '中长期',
    frequency: '低频择时',
    risk: '震荡市反复交易',
    tone: 'green',
  },
  {
    id: 'balanced-control',
    title: '50/30/20防守组合',
    subtitle: '沪深300、黄金与现金固定配置，不按结果重新调权重。',
    symbol: 'CSI300',
    strategy: 'monthly_50_30_20',
    startDate: '2016-01-01',
    holding: '长期',
    frequency: '月度再平衡',
    risk: '风险资产同步下跌',
    tone: 'amber',
  },
  {
    id: 'industry-rotation',
    title: '十行业ETF月末轮动',
    subtitle: '过去6个月动量前2等权；沪深300跌破120日均线后转现金。',
    symbol: 'CSI300',
    strategy: 'industry_top2_6m_sma120',
    startDate: '2016-01-01',
    holding: '月度持有',
    frequency: '月末信号',
    risk: '行业集中与滞后',
    tone: 'green',
  },
  {
    id: 'hang-seng-tech',
    title: '恒生科技观察',
    subtitle: '把港股科技的指数表现和人民币 QDII ETF 代理分开观察。',
    symbol: 'HSTECH_QDII',
    strategy: 'buy_hold',
    startDate: '2021-05-25',
    holding: '中长期',
    frequency: '一次建仓',
    risk: '汇率、溢价与科技波动',
    tone: 'cyan',
  },
  {
    id: 'dow-jones-baseline',
    title: '道琼斯长期观察',
    subtitle: '同时提供 DJIA 指数和 513400 QDII ETF 的价格诊断。',
    symbol: 'DOW30_QDII',
    strategy: 'buy_hold',
    startDate: '2024-02-02',
    holding: '中长期',
    frequency: '一次建仓',
    risk: '历史较短、汇率与溢价',
    tone: 'blue',
  },
];

const marketResearchResources = [
  { name: 'TradingView', label: '跨市场图表', detail: '登录后可保存自选与图表布局', href: 'https://www.tradingview.com/markets/' },
  { name: 'JoinQuant 聚宽', label: 'A股研究平台', detail: '外部账户独立登录，不与本应用共享密码', href: 'https://www.joinquant.com/' },
  { name: 'Nasdaq Market Activity', label: '官方市场页', detail: '核对纳指成分与市场活动', href: 'https://www.nasdaq.com/market-activity' },
  { name: 'S&P Dow Jones Indices', label: '官方指数页', detail: '核对标普500方法与指数资料', href: 'https://www.spglobal.com/spdji/en/indices/equity/sp-500/' },
  { name: 'FRED', label: '公开宏观数据', detail: '利率、通胀与经济周期研究', href: 'https://fred.stlouisfed.org/' },
  { name: 'PandaAiquant', label: '开源项目', detail: '借鉴策略入口和运行流程，不采信收益宣传', href: 'https://github.com/PandaAI/PandaAiquant' },
  { name: 'QuantGPT', label: '开源因子智能体', detail: '借鉴因子研究任务拆分，不复制未经验证结论', href: 'https://github.com/Miasyster/QuantGPT' },
  { name: 'Microsoft Qlib', label: '开源量化研究', detail: '借鉴数据、因子、模型和回测的分层架构', href: 'https://github.com/microsoft/qlib' },
] as const;

const moduleCards: Array<{
  section: WorkspaceSection;
  title: string;
  detail: string;
  icon: typeof Globe2;
  tone: string;
}> = [
  { section: 'market', title: '全球情报', detail: '查看真实市场价格、日期和数据来源', icon: Globe2, tone: 'cyan' },
  { section: 'committee', title: '投资委员会', detail: '围绕同一份真实结果提出支持与反对意见', icon: BrainCircuit, tone: 'violet' },
  { section: 'research', title: '策略实验室', detail: '运行十年回测、样本外考试和参数稳定性检查', icon: FlaskConical, tone: 'green' },
  { section: 'etf-audit', title: 'ETF轮动验收', detail: '查看冻结参数的一次性最终考试与否决证据', icon: ClipboardCheck, tone: 'red' },
  { section: 'cross-border', title: '跨境ETF研究', detail: '纳指与标普的费用、溢价、黄金基准和反过拟合', icon: Globe2, tone: 'cyan' },
  { section: 'portfolio', title: '组合管理', detail: '对照单资产、黄金、现金与固定再平衡方案', icon: WalletCards, tone: 'amber' },
  { section: 'risk', title: '风险指挥中心', detail: '查看真实回撤和明确标注的假设压力情景', icon: ShieldAlert, tone: 'red' },
  { section: 'execution', title: '模拟与执行', detail: '检查交易日志、换手、手续费和滑点', icon: Activity, tone: 'blue' },
];

const statusLabels: Record<ValidationStatus, string> = {
  pass: '通过',
  warning: '待补证',
  fail: '未通过',
};

function signedPercent(value: number, digits = 2) {
  return `${value > 0 ? '+' : ''}${value.toFixed(digits)}%`;
}

function compactCurrency(value: number) {
  if (Math.abs(value) >= 100_000_000) return `¥${(value / 100_000_000).toFixed(2)}亿`;
  if (Math.abs(value) >= 10_000) return `¥${(value / 10_000).toFixed(1)}万`;
  return formatCurrency(value);
}

function metricTone(value: number) {
  return value > 0 ? 'positive' : value < 0 ? 'negative' : 'neutral';
}

function EmptyResearch({ loading, error, onRun }: { loading: boolean; error: string | null; onRun: () => void }) {
  return (
    <article className="rw-empty">
      {loading ? <LoaderCircle className="spin" size={28} /> : error ? <AlertTriangle size={28} /> : <LineChart size={28} />}
      <h3>{loading ? '正在读取真实行情并计算' : error ? '本次研究没有完成' : '还没有真实回测结果'}</h3>
      <p>{loading ? '十年日线、黄金基准和样本外检查通常需要几秒。' : error ?? '运行一次回测后，这里才会显示指标；不会用合成数据填空。'}</p>
      {!loading && <button className="rw-primary" onClick={onRun}><RefreshCw size={15} />运行默认十年回测</button>}
    </article>
  );
}

type EquityChartView = 'wealth' | 'relative' | 'drawdown';
type EquitySeriesId = 'strategy' | 'asset' | 'gold' | 'cash' | 'sector';

const equitySeriesMeta: Array<{ id: EquitySeriesId; name: string; color: string }> = [
  { id: 'strategy', name: '策略', color: '#14785d' },
  { id: 'asset', name: '标的持有', color: '#2f6fb4' },
  { id: 'gold', name: '黄金', color: '#a46c12' },
  { id: 'cash', name: '现金', color: '#879492' },
  { id: 'sector', name: '十行业等权', color: '#76519b' },
];

function EquityChart({ result, compact = false }: { result: BacktestResult; compact?: boolean }) {
  const [view, setView] = useState<EquityChartView>('wealth');
  const [visible, setVisible] = useState<Record<EquitySeriesId, boolean>>({ strategy: true, asset: true, gold: true, cash: false, sector: true });
  const seriesMeta = result.benchmarks.some((benchmark) => benchmark.id === 'sector_equal_weight')
    ? equitySeriesMeta
    : equitySeriesMeta.filter((item) => item.id !== 'sector');
  const option = useMemo(() => {
    const raw: Record<EquitySeriesId, number[]> = {
      strategy: result.curve.map((point) => point.strategyValue),
      asset: result.curve.map((point) => point.assetBenchmarkValue),
      gold: result.curve.map((point) => point.goldBenchmarkValue),
      cash: result.curve.map((point) => point.cashBenchmarkValue),
      sector: result.curve.map((point) => point.sectorEqualWeightValue ?? point.assetBenchmarkValue),
    };
    const drawdown = (values: number[]) => {
      let peak = values[0] ?? 1;
      return values.map((value) => {
        peak = Math.max(peak, value);
        return peak === 0 ? 0 : (value / peak - 1) * 100;
      });
    };
    const values: Record<EquitySeriesId, number[]> = view === 'wealth'
      ? raw
      : view === 'relative'
        ? {
            strategy: raw.strategy.map((value, index) => (value / raw.asset[index] - 1) * 100),
            asset: raw.asset.map(() => 0),
            gold: raw.gold.map((value, index) => (value / raw.asset[index] - 1) * 100),
            cash: raw.cash.map((value, index) => (value / raw.asset[index] - 1) * 100),
            sector: raw.sector.map((value, index) => (value / raw.asset[index] - 1) * 100),
          }
        : {
            strategy: drawdown(raw.strategy),
            asset: drawdown(raw.asset),
            gold: drawdown(raw.gold),
            cash: drawdown(raw.cash),
            sector: drawdown(raw.sector),
          };
    const names = Object.fromEntries(seriesMeta.map((item) => [item.id, item.name])) as Record<EquitySeriesId, string>;
    const displayValue = (value: number) => view === 'wealth' ? compactCurrency(value) : `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
    return {
      animation: false,
      color: seriesMeta.map((item) => item.color),
      backgroundColor: 'transparent',
      grid: { left: compact ? 14 : 20, right: 18, top: 42, bottom: 28, containLabel: true },
      legend: {
        top: 4,
        right: 4,
        textStyle: { color: '#667877', fontSize: 11 },
        itemWidth: 18,
        data: seriesMeta.map((item) => item.name),
        selected: Object.fromEntries(seriesMeta.map((item) => [item.name, visible[item.id]])),
      },
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: '#ffffff',
        borderColor: '#cfdad7',
        textStyle: { color: '#172426', fontSize: 12 },
        formatter: (params: Array<{ axisValue: string; marker: string; seriesName: string; value: number }>) => {
          const point = result.curve.find((item) => item.date === params[0]?.axisValue);
          const lines = params.map((item) => `${item.marker}${item.seriesName}：${displayValue(item.value)}`);
          if (point) lines.push(`仓位：${point.positionPercent}% · ${point.phase === 'research' ? '研究期' : '样本外'}`);
          return [`<b>${params[0]?.axisValue ?? ''}</b>`, ...lines].join('<br/>');
        },
      },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: result.curve.map((point) => point.date),
        axisLine: { lineStyle: { color: '#cfdad7' } },
        axisTick: { show: false },
        axisLabel: { color: '#6b7b7a', fontSize: 10, hideOverlap: true, interval: 'auto', margin: 12 },
      },
      yAxis: {
        type: 'value',
        scale: view !== 'drawdown',
        max: view === 'drawdown' ? 0 : undefined,
        splitLine: { lineStyle: { color: '#e6ecea' } },
        axisLabel: { color: '#6b7b7a', fontSize: 10, formatter: (value: number) => displayValue(value) },
      },
      series: seriesMeta.map((item) => ({
        name: names[item.id],
        type: 'line',
        data: values[item.id],
        showSymbol: false,
        lineStyle: { width: item.id === 'strategy' ? 2.8 : 1.6, type: item.id === 'cash' ? 'dashed' : 'solid' },
        areaStyle: item.id === 'strategy' && view !== 'relative' ? { color: 'rgba(20,120,93,.06)' } : undefined,
        markLine: item.id === 'strategy' ? {
          symbol: 'none',
          label: { color: '#946515', formatter: '样本外起点', position: 'insideEndTop' },
          lineStyle: { color: '#b1832d', type: 'dashed', width: 1 },
          data: [{ xAxis: result.data.splitDate }],
        } : undefined,
      })),
    };
  }, [compact, result, seriesMeta, view, visible]);
  const height = compact ? 300 : 410;
  return (
    <div className="rw-equity-chart">
      <div className="rw-chart-controls">
        <div className="rw-chart-views" role="group" aria-label="图表视图">
          {([['wealth', '资金曲线'], ['relative', '相对标的'], ['drawdown', '回撤曲线']] as const).map(([id, label]) => (
            <button key={id} className={view === id ? 'active' : ''} onClick={() => setView(id)}>{label}</button>
          ))}
        </div>
        <div className="rw-chart-series" role="group" aria-label="显示曲线">
          {seriesMeta.map((item) => (
            <button key={item.id} className={visible[item.id] ? 'active' : ''} aria-pressed={visible[item.id]} onClick={() => setVisible((current) => ({ ...current, [item.id]: !current[item.id] }))}>
              <i style={{ backgroundColor: item.color }} />{item.name}
            </button>
          ))}
        </div>
      </div>
      {result.strategy.id === 'buy_hold' && <p className="rw-chart-overlap-note"><CheckCircle2 size={13} />当前策略就是买入持有，因此“策略”和“标的持有”会几乎重合；两者差异主要来自手续费与滑点。可切换“相对标的”查看差值。</p>}
      <Suspense fallback={<div className="rw-chart-loading" style={{ height }}><LoaderCircle className="spin" size={20} />正在加载图表</div>}><LightChart option={option} height={height} /></Suspense>
    </div>
  );
}

type MarketChartView = 'candle' | 'returns' | 'volume';

function MarketPriceChart({ result }: { result: BacktestResult }) {
  const [view, setView] = useState<MarketChartView>('candle');
  const [range, setRange] = useState<MarketPriceRange>('1m');
  const [showReferences, setShowReferences] = useState(true);
  const series = useMemo(() => filterPriceSeriesByRange(result.priceSeries, range), [result.priceSeries, range]);
  const referenceLevels = useMemo(() => calculateMarketReferenceLevels(result.priceSeries), [result.priceSeries]);
  const actualStartDate = series[0]?.date ?? result.data.actualStartDate;
  const actualEndDate = series.at(-1)?.date ?? result.data.actualEndDate;
  const option = useMemo(() => {
    const categories = series.map((point) => point.date);
    const base = series[0]?.close ?? 1;
    const formatDate = (value: string) => range === 'all' || range === '10y' || range === '5y' ? value.slice(0, 7) : value.slice(5).replace('-', '/');
    const commonAxis = {
      type: 'category' as const,
      data: categories,
      axisTick: { show: false },
      axisLabel: { color: '#6b7b7a', fontSize: 10, hideOverlap: true, interval: 'auto', margin: 12, formatter: formatDate },
      axisLine: { lineStyle: { color: '#cfdad7' } },
    };
    if (view === 'returns') {
      return {
        animation: false,
        grid: { left: 18, right: 18, top: 25, bottom: 28, containLabel: true },
        xAxis: commonAxis,
        yAxis: { type: 'value', axisLabel: { color: '#6b7b7a', formatter: '{value}%' }, splitLine: { lineStyle: { color: '#e6ecea' } } },
        tooltip: { trigger: 'axis', confine: true, backgroundColor: '#fff', borderColor: '#cfdad7', textStyle: { color: '#172426' }, formatter: (params: Array<{ axisValue: string; value: number }>) => `${params[0]?.axisValue ?? ''}<br/>累计价格变化：${(params[0]?.value ?? 0).toFixed(2)}%` },
        series: [{ type: 'line', data: series.map((point) => (point.close / base - 1) * 100), showSymbol: false, lineStyle: { color: '#2f6fb4', width: 2 }, areaStyle: { color: 'rgba(47,111,180,.08)' } }],
      };
    }
    if (view === 'volume') {
      return {
        animation: false,
        grid: { left: 18, right: 18, top: 25, bottom: 28, containLabel: true },
        xAxis: commonAxis,
        yAxis: { type: 'value', axisLabel: { color: '#6b7b7a', formatter: (value: number) => value >= 1e8 ? `${(value / 1e8).toFixed(1)}亿` : `${(value / 1e4).toFixed(0)}万` }, splitLine: { lineStyle: { color: '#e6ecea' } } },
        tooltip: { trigger: 'axis', confine: true, backgroundColor: '#fff', borderColor: '#cfdad7', textStyle: { color: '#172426' } },
        series: [{ type: 'bar', data: series.map((point) => point.volume), itemStyle: { color: '#2f6fb4', opacity: .7 } }],
      };
    }
    const marketLevels = showReferences && referenceLevels && view === 'candle' ? referenceLevels : null;
    const lowBound = marketLevels ? Math.min(...series.map((point) => point.low), marketLevels.risk) : undefined;
    const highBound = marketLevels ? Math.max(...series.map((point) => point.high), marketLevels.target) : undefined;
    const yPadding = lowBound !== undefined && highBound !== undefined ? Math.max((highBound - lowBound) * 0.05, 0.01) : 0;
    return {
      animation: false,
      grid: { left: 18, right: 18, top: 30, bottom: 34, containLabel: true },
      xAxis: commonAxis,
      yAxis: {
        type: 'value', scale: true,
        min: lowBound === undefined ? undefined : lowBound - yPadding,
        max: highBound === undefined ? undefined : highBound + yPadding,
        axisLabel: { color: '#6b7b7a', fontSize: 10 },
        splitLine: { lineStyle: { color: '#e9edec', width: 1 } },
        axisLine: { show: false },
        axisTick: { show: false },
      },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'cross', crossStyle: { color: '#bbb' } },
        confine: true,
        backgroundColor: '#fafaf9',
        borderColor: '#d9dddc',
        textStyle: { color: '#172426', fontSize: 12 },
        extraCssText: 'border-radius:6px;box-shadow:0 2px 8px rgba(0,0,0,.08);padding:10px 14px;',
        formatter: (params: Array<{ axisValue: string; data: number[] }>) => {
          const [open = 0, close = 0, low = 0, high = 0] = params[0]?.data ?? [];
          const change = open === 0 ? 0 : (close / open - 1) * 100;
          const tone = change >= 0 ? '#00a854' : '#ef4444';
          return [
            `<b style="font-size:13px">${params[0]?.axisValue ?? ''}</b>`,
            `<span style="color:#6b7b7a">开盘</span> ${open.toFixed(3)}　<span style="color:#6b7b7a">最高</span> ${high.toFixed(3)}`,
            `<span style="color:#6b7b7a">收盘</span> ${close.toFixed(3)}　<span style="color:#6b7b7a">最低</span> ${low.toFixed(3)}`,
            `<span style="color:${tone};font-weight:700;font-size:13px">${change >= 0 ? '▲' : '▼'} ${change >= 0 ? '+' : ''}${change.toFixed(2)}%</span>`,
          ].join('<br/>');
        },
      },
      series: [{
        type: 'candlestick',
        name: '日K',
        data: series.map((point) => [point.open, point.close, point.low, point.high]),
        barMinWidth: 5,
        barMaxWidth: 15,
        itemStyle: {
          color: '#00a854',
          color0: '#ef4444',
          borderColor: '#00a854',
          borderColor0: '#ef4444',
          borderWidth: 1.5,
          opacity: 0.92,
        },
        markArea: marketLevels ? {
          silent: true,
          label: { show: false },
          data: [
            [{ yAxis: marketLevels.currentClose, itemStyle: { color: 'rgba(0,168,84,.06)' } }, { yAxis: marketLevels.target }],
            [{ yAxis: marketLevels.risk, itemStyle: { color: 'rgba(239,68,68,.06)' } }, { yAxis: marketLevels.currentClose }],
          ],
        } : undefined,
        markLine: marketLevels ? {
          symbol: 'none',
          precision: 3,
          animation: false,
          data: [
            { yAxis: marketLevels.previousHigh, name: '前日高点', lineStyle: { color: '#b8860b', type: 'dashed', width: 1 }, label: { formatter: `前日高 ${marketLevels.previousHigh.toFixed(3)}`, color: '#8b6914', position: 'insideEndTop', fontSize: 10 } },
            { yAxis: marketLevels.previousLow, name: '前日低点', lineStyle: { color: '#b8860b', type: 'dashed', width: 1 }, label: { formatter: `前日低 ${marketLevels.previousLow.toFixed(3)}`, color: '#8b6914', position: 'insideEndBottom', fontSize: 10 } },
            { yAxis: marketLevels.target, name: 'ATR目标', lineStyle: { color: '#00a854', type: 'solid', width: 1.3 }, label: { formatter: `目标 ${marketLevels.target.toFixed(3)}`, color: '#008544', position: 'insideStartTop', fontSize: 10 } },
            { yAxis: marketLevels.risk, name: 'ATR风险', lineStyle: { color: '#ef4444', type: 'solid', width: 1.3 }, label: { formatter: `风险 ${marketLevels.risk.toFixed(3)}`, color: '#d43030', position: 'insideStartBottom', fontSize: 10 } },
            { yAxis: marketLevels.currentClose, name: '最新收盘', lineStyle: { color: '#6b7280', type: 'dotted', width: 1 }, label: { formatter: `收盘 ${marketLevels.currentClose.toFixed(3)}`, color: '#6b7280', position: 'insideStart', fontSize: 10 } },
          ],
        } : undefined,
      }],
    };
  }, [range, referenceLevels, series, showReferences, view]);
  return (
    <section className="rw-panel rw-price-panel">
      <header className="rw-panel-head"><div><span>MARKET STRUCTURE</span><h3>真实价格、成交量与累计变化</h3><p>使用同一份复权日线；不把指数曲线伪装成逐笔行情。</p></div><BarChart3 size={20} /></header>
      <div className="rw-price-tools" role="group" aria-label="价格图表视图和时间范围">
        <div className="rw-price-range-controls" role="group" aria-label="价格图表时间范围">
          {MARKET_PRICE_RANGES.map(({ id, label }) => <button key={id} className={range === id ? 'active' : ''} onClick={() => setRange(id)}>{label}</button>)}
        </div>
        <div className="rw-price-view-controls" role="group" aria-label="价格图表视图">
          {([['candle', 'K线'], ['returns', '累计变化'], ['volume', '成交量']] as const).map(([id, label]) => <button key={id} className={view === id ? 'active' : ''} onClick={() => setView(id)}>{label}</button>)}
          <button className={showReferences ? 'active' : ''} aria-pressed={showReferences} onClick={() => setShowReferences((current) => !current)}><Target size={12} />参考线</button>
        </div>
        <span>区间 {actualStartDate} — {actualEndDate} · 样本点 {series.length}</span>
      </div>
      {view === 'candle' && referenceLevels && <div className="rw-kline-reference-strip" aria-label="K线参考位">
        <span className="previous"><i />前日高 {referenceLevels.previousHigh.toFixed(3)} · 前日低 {referenceLevels.previousLow.toFixed(3)}</span>
        <span className="target"><i />目标 {referenceLevels.target.toFixed(3)}</span>
        <span className="risk"><i />风险 {referenceLevels.risk.toFixed(3)}</span>
        <small>ATR14 {referenceLevels.atr.toFixed(3)} · 情景参考，不是交易信号</small>
      </div>}
      <Suspense fallback={<div className="rw-chart-loading" style={{ height: 340 }}><LoaderCircle className="spin" size={20} />正在加载价格图</div>}><LightChart option={option} height={340} /></Suspense>
    </section>
  );
}

function factorTone(status: FactorObservation['status']) {
  return status === 'support' ? 'support' : status === 'challenge' ? 'challenge' : 'neutral';
}

function formatFactorValue(observation: FactorObservation) {
  if (observation.value === null) return '—';
  if (observation.id === 'liquidity20') return observation.value >= 100_000_000 ? `¥${(observation.value / 100_000_000).toFixed(2)}亿` : `¥${(observation.value / 10_000).toFixed(0)}万`;
  return `${observation.value > 0 ? '+' : ''}${observation.value.toFixed(2)}${observation.unit}`;
}

function FactorAnalysisPanel({ result }: { result: BacktestResult }) {
  const analysis = result.factorAnalysis;
  return (
    <section className="rw-panel rw-factor-panel">
      <header className="rw-panel-head"><div><span>FACTOR LAB · {analysis.asOf}</span><h3>因子分析：解释行情，不承诺预测</h3><p>{analysis.method}</p></div><Radar size={20} /></header>
      <div className="rw-factor-observations">
        {analysis.observations.map((observation) => <article key={observation.id} className={factorTone(observation.status)}><span>{observation.label}</span><strong>{formatFactorValue(observation)}</strong><small>{observation.interpretation}</small></article>)}
      </div>
      <div className="rw-factor-decomposition">
        <div><span>平均投入</span><b>{analysis.decomposition.averageInvestedPercent}%</b></div>
        <div><span>平均现金</span><b>{analysis.decomposition.averageCashPercent}%</b></div>
        <div><span>成本拖累</span><b>{analysis.decomposition.estimatedCostPercent}%</b></div>
      </div>
      <div className="rw-table-wrap"><table className="rw-table rw-factor-table"><thead><tr><th>历史条件分组</th><th>正信号样本</th><th>负信号样本</th><th>正信号未来收益</th><th>负信号未来收益</th><th>差值</th></tr></thead><tbody>{analysis.tests.map((test) => <tr key={test.id}><td>{test.label}<small>{test.warning}</small></td><td>{test.positiveObservations}</td><td>{test.negativeObservations}</td><td className={metricTone(test.positiveAverageForwardReturnPercent)}>{signedPercent(test.positiveAverageForwardReturnPercent)}</td><td className={metricTone(test.negativeAverageForwardReturnPercent)}>{signedPercent(test.negativeAverageForwardReturnPercent)}</td><td className={metricTone(test.advantagePercent)}>{signedPercent(test.advantagePercent)}</td></tr>)}</tbody></table></div>
      <div className="rw-factor-warnings"><AlertTriangle size={15} /><div>{analysis.warnings.map((warning) => <p key={warning}>{warning}</p>)}</div></div>
    </section>
  );
}

function ResearchWorkflowPanel({ result }: { result: BacktestResult }) {
  const workflow = result.researchWorkflow;
  return (
    <section className="rw-panel rw-workflow-panel">
      <header className="rw-panel-head"><div><span>TRADINGAGENTS-INSPIRED RESEARCH GRAPH</span><h3>研究委员会：证据如何流到最终决定</h3><p>采用多角色分工与多空辩论；每个节点只引用本次真实回测、因子和数据质量结果。</p></div><Workflow size={20} /></header>
      <div className="rw-workflow-track">
        {workflow.stages.map((stage, index) => <div key={stage.id} className={`rw-workflow-stage ${stage.status}`}><span className="rw-workflow-number">{String(index + 1).padStart(2, '0')}</span><div><b>{stage.role}</b><strong>{stage.title}</strong><p>{stage.summary}</p><small>{stage.evidence[0] ?? '暂无证据摘要'}</small></div></div>)}
      </div>
      <div className="rw-debate-grid">
        <article className="bull"><span>看多研究员</span><b>{workflow.debate.bull}</b><p>支持证据只代表值得继续观察，不等于批准交易。</p></article>
        <article className="bear"><span>看空研究员</span><b>{workflow.debate.bear}</b><p>反方优先寻找基准落后、门禁失败和因子失效。</p></article>
        <article className="judge"><span>裁判 / 风险官</span><b>{workflow.debate.judge}</b><p>最终决定由样本外、成本、数据质量和权限状态共同决定。</p></article>
      </div>
      <div className={`rw-portfolio-decision ${workflow.portfolioDecision.action}`}><div><span>组合经理最终决定</span><h4>{workflow.portfolioDecision.label}</h4><p>{workflow.portfolioDecision.rationale}</p><small>失效条件：{workflow.portfolioDecision.invalidation}</small></div><strong>{workflow.portfolioDecision.confidencePercent}%<small>证据把握</small></strong></div>
      <div className="rw-research-memory"><div><span>PRIVATE RESEARCH MEMORY</span><b>本次复盘要点</b></div><ul>{workflow.memory.keyLessons.map((lesson) => <li key={lesson}>{lesson}</li>)}</ul><p>下一次优先：{workflow.memory.nextReview}</p></div>
    </section>
  );
}

function SourceStrip({ result }: { result: BacktestResult }) {
  return (
    <div className="rw-source-strip">
      <span><Database size={14} />{result.data.primary.providerLabel}</span>
      <span><CalendarRange size={14} />{result.data.actualStartDate} — {result.data.actualEndDate}</span>
      <span><TableProperties size={14} />{result.data.tradingDays.toLocaleString()} 个交易日</span>
      <span><Clock3 size={14} />抓取 {new Date(result.data.primary.fetchedAt).toLocaleString('zh-CN')}</span>
    </div>
  );
}

function MetricCard({ label, value, detail, tone = 'neutral' }: { label: string; value: string; detail: string; tone?: string }) {
  return <article className={`rw-metric ${tone}`}><span>{label}</span><strong>{value}</strong><small>{detail}</small></article>;
}

function ValidationList({ result, limit }: { result: BacktestResult; limit?: number }) {
  const checks = limit ? result.validation.slice(0, limit) : result.validation;
  return (
    <div className="rw-validation-list">
      {checks.map((check) => (
        <div key={check.name}>
          <span className={`rw-validation-icon ${check.status}`}>
            {check.status === 'pass' ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
          </span>
          <div><b>{check.name}</b><small>{check.detail}</small></div>
          <em className={check.status}>{statusLabels[check.status]}</em>
        </div>
      ))}
    </div>
  );
}

function MetricsTable({ result }: { result: BacktestResult }) {
  const rows: Array<{ label: string; metrics: MetricSet }> = [
    { label: result.strategy.name, metrics: result.metrics.outOfSample },
    ...result.benchmarks.map((benchmark) => ({ label: benchmark.label, metrics: benchmark.metrics.outOfSample })),
  ];
  return (
    <div className="rw-table-wrap">
      <table className="rw-table">
        <thead><tr><th>样本外方案</th><th>总收益</th><th>年化</th><th>最大回撤</th><th>波动率</th><th>Sharpe</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.label}><td>{row.label}</td><td className={metricTone(row.metrics.totalReturnPercent)}>{signedPercent(row.metrics.totalReturnPercent)}</td><td className={metricTone(row.metrics.cagrPercent)}>{signedPercent(row.metrics.cagrPercent)}</td><td className="negative">-{row.metrics.maxDrawdownPercent.toFixed(2)}%</td><td>{row.metrics.volatilityPercent.toFixed(2)}%</td><td>{row.metrics.sharpe.toFixed(2)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

function RotationAnalysisPanel({ result }: { result: BacktestResult }) {
  const analysis = result.rotationAnalysis;
  if (!analysis) return null;
  const selected = analysis.latestRanking.filter((item) => item.selected);
  return (
    <section className="rw-panel rw-rotation-panel">
      <header className="rw-panel-head">
        <div><span>MONTH-END ROTATION LEDGER</span><h3>十行业 ETF 月末轮动明细</h3><p>排名只使用信号日及以前的前复权收盘价；下一个交易日收盘执行。</p></div>
        <RefreshCw size={20} />
      </header>
      <div className="rw-rotation-summary">
        <div><span>最新月末信号</span><strong>{analysis.latestSignalDate ?? '—'}</strong><small>执行 {analysis.latestExecutionDate ?? '尚未执行'}</small></div>
        <div className={analysis.latestRiskOn ? 'risk-on' : 'risk-off'}><span>120日风控</span><strong>{analysis.latestRiskOn ? '持仓' : '空仓'}</strong><small>沪深300 {analysis.latestMarketClose?.toFixed(2) ?? '—'} / 均线 {analysis.latestMarketSma?.toFixed(2) ?? '—'}</small></div>
        <div><span>当前入选</span><strong>{selected.map((item) => item.code).join(' · ') || '现金'}</strong><small>{selected.map((item) => item.sector).join(' / ') || '风险闸门关闭'}</small></div>
        <div><span>月度检查</span><strong>{analysis.rebalanceCount} 次</strong><small>{analysis.cashRebalanceCount} 次空仓</small></div>
      </div>
      <div className="rw-rotation-grid">
        <div>
          <h4>最新六个月动量排名</h4>
          <div className="rw-table-wrap"><table className="rw-table rw-rotation-ranking"><thead><tr><th>排名</th><th>行业</th><th>ETF</th><th>126日收益</th><th>目标</th></tr></thead><tbody>
            {analysis.latestRanking.map((item) => <tr key={item.code} className={item.selected ? 'selected' : ''}><td>#{item.rank}</td><td>{item.sector}</td><td>{item.name}<small>{item.code}</small></td><td className={metricTone(item.momentumPercent)}>{signedPercent(item.momentumPercent)}</td><td>{item.selected ? '50%' : '0%'}</td></tr>)}
          </tbody></table></div>
        </div>
        <div>
          <h4>最近 12 次月度执行</h4>
          <div className="rw-table-wrap"><table className="rw-table"><thead><tr><th>信号 / 执行</th><th>风控</th><th>持仓</th></tr></thead><tbody>
            {analysis.recentRebalances.map((item) => <tr key={item.executionDate}><td>{item.signalDate}<small>{item.executionDate}</small></td><td className={item.riskOn ? 'positive' : 'negative'}>{item.riskOn ? '持仓' : '空仓'}</td><td>{item.selectedCodes.join(' · ') || '现金'}</td></tr>)}
          </tbody></table></div>
        </div>
      </div>
      <div className="rw-rotation-pool">
        <h4>固定十行业 ETF 池</h4>
        <div>{analysis.pool.map((item) => <a key={item.code} href={item.sourceUrl} target="_blank" rel="noreferrer"><b>{item.sector}</b><span>{item.code} · {item.name}</span><small>{item.firstDate} 至 {item.lastDate} · {item.observations} 条</small><ExternalLink size={11} /></a>)}</div>
      </div>
      <div className="rw-factor-warnings"><AlertTriangle size={15} /><div>{analysis.warnings.map((warning) => <p key={warning}>{warning}</p>)}</div></div>
    </section>
  );
}

function StrategyTemplateRail({
  request,
  onRequestChange,
  onRun,
  compact = false,
}: {
  request: BacktestRequest;
  onRequestChange: (next: BacktestRequest) => void;
  onRun: (override?: BacktestRequest) => Promise<void>;
  compact?: boolean;
}) {
  const applyTemplate = (template: ResearchTemplate, run = false) => {
    const next: BacktestRequest = {
      ...request,
      symbol: template.symbol,
      strategy: template.strategy,
      startDate: template.startDate,
      endDate: new Date().toISOString().slice(0, 10),
      feeBps: template.symbol.endsWith('_QDII') ? 3 : request.feeBps,
      slippageBps: template.symbol.endsWith('_QDII') ? 10 : request.slippageBps,
    };
    onRequestChange(next);
    if (run) void onRun(next);
  };

  return (
    <section className={`rw-template-rail ${compact ? 'compact' : ''}`} data-tour="strategy-templates">
      <header className="rw-template-head">
        <div>
          <span><Target size={14} />PANDAAI-STYLE STRATEGY PICKER</span>
          <h3>先选研究方案，再决定是否改参数</h3>
          <p>每个模板都显示适用市场、持有周期、交易频率和主要风险；模板只是研究起点，不是投资推荐。</p>
        </div>
        <div className="rw-template-state"><ShieldCheck size={14} /><b>固定参数 · 真实回测</b></div>
      </header>
      <div className="rw-template-grid">
        {researchTemplates.map((template) => {
          const selected = request.symbol === template.symbol && request.strategy === template.strategy;
          return (
            <article key={template.id} className={`rw-template-card ${template.tone} ${selected ? 'selected' : ''}`}>
              <button className="rw-template-select" onClick={() => applyTemplate(template)} aria-pressed={selected}>
                <span className="rw-template-card-top"><b>{template.title}</b>{selected && <em>当前</em>}</span>
                <small>{template.subtitle}</small>
                <div className="rw-template-meta"><span>{template.holding}</span><span>{template.frequency}</span><span>{template.risk}</span></div>
              </button>
              <button className="rw-template-run" onClick={() => applyTemplate(template, true)}><Zap size={14} />载入并运行</button>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function DashboardSection(props: ResearchWorkspaceProps) {
  const { result, loading, error, overview, onRun, onNavigate } = props;
  if (!result) return <EmptyResearch loading={loading} error={error} onRun={() => void onRun()} />;
  const oos = result.metrics.outOfSample;
  const gold = result.benchmarks.find((benchmark) => benchmark.id === 'gold')!;
  return (
    <div className="rw-stack">
      <section className="rw-hero">
        <div>
          <span className="rw-eyebrow"><Radar size={13} />REAL DATA · REPRODUCIBLE RESEARCH</span>
          <h2>{result.asset.name} · {result.strategy.name}</h2>
          <p>{result.comparison.honestConclusion}</p>
          <div className="rw-hero-actions">
            <button className="rw-primary" onClick={() => onNavigate('research')}><FlaskConical size={16} />修改并重新回测</button>
            <button className="rw-secondary" onClick={() => void onRun()} disabled={loading}>{loading ? <LoaderCircle className="spin" size={15} /> : <RefreshCw size={15} />}刷新真实结果</button>
          </div>
        </div>
        <aside className={`rw-verdict ${result.verdict.level}`}>
          <span>研究裁决</span>
          <strong>{result.verdict.title}</strong>
          <p>{result.verdict.detail}</p>
          <b><LockKeyhole size={14} />真实资金：关闭</b>
        </aside>
      </section>

      <section className="rw-command-strip">
        <div className="rw-command-copy"><span>今天能做什么</span><h3>从一个可验证的问题开始</h3><p>研究数据默认私有；当前只允许虚拟资金和历史回测。</p></div>
        <div className="rw-command-status"><span><b>仅研究</b>个人数据私有</span><span><b>可模拟</b>含费用与滑点</span><span><b className="blocked">禁止实盘</b>人工总开关关闭</span></div>
        <div className="rw-command-actions">
          <button className="rw-primary" onClick={() => onNavigate('cross-border')}><Globe2 size={15} />研究跨境ETF</button>
          <button className="rw-secondary" onClick={() => onNavigate('research')}><FlaskConical size={15} />运行第一次回测</button>
          <button className="rw-text-link" onClick={() => onNavigate('risk')}><ShieldAlert size={14} />先看风险门禁 <ArrowRight size={13} /></button>
        </div>
      </section>

      <StrategyTemplateRail request={props.request} onRequestChange={props.onRequestChange} onRun={onRun} compact />

      <SourceStrip result={result} />

      <section className="rw-metric-grid">
        <MetricCard label="样本外年化" value={signedPercent(oos.cagrPercent)} detail={`${result.data.splitDate} 之后独立考试`} tone={metricTone(oos.cagrPercent)} />
        <MetricCard label="黄金样本外年化" value={signedPercent(gold.metrics.outOfSample.cagrPercent)} detail={`策略相差 ${signedPercent(result.comparison.versusGoldOosCagrPercent)}`} tone="gold" />
        <MetricCard label="样本外最大回撤" value={`-${oos.maxDrawdownPercent.toFixed(2)}%`} detail={`全区间 -${result.metrics.full.maxDrawdownPercent.toFixed(2)}% · ${oos.maxDrawdownPeakDate ?? '—'} 至 ${oos.maxDrawdownTroughDate ?? '—'}`} tone="negative" />
        <MetricCard label="真实摩擦估算" value={compactCurrency(result.execution.estimatedTotalCost)} detail={`${result.execution.tradeCount} 次交易 · 换手 ${result.execution.totalTurnoverPercent}%`} />
      </section>

      <section className="rw-panel rw-chart-panel" data-tour="result-explanation">
        <header className="rw-panel-head"><div><span>真实净值对照</span><h3>策略没有被允许“单独表演”</h3><p>同图对比标的持有、黄金与现金；虚线右侧为样本外期。</p></div><BarChart3 size={20} /></header>
        <EquityChart result={result} compact />
      </section>

      <section className="rw-two-col">
        <article className="rw-panel rw-honesty">
          <header className="rw-panel-head"><div><span>HONESTY CHECK</span><h3>先回答：复杂方法值得吗？</h3></div><AlertOctagon size={20} /></header>
          <p>{result.comparison.honestConclusion}</p>
          <div className="rw-comparison-bars">
            <div><span>相对标的持有</span><b className={metricTone(result.comparison.versusAssetOosCagrPercent)}>{signedPercent(result.comparison.versusAssetOosCagrPercent)} 年化</b></div>
            <div><span>相对黄金</span><b className={metricTone(result.comparison.versusGoldOosCagrPercent)}>{signedPercent(result.comparison.versusGoldOosCagrPercent)} 年化</b></div>
            <div><span>相对现金</span><b className={metricTone(result.comparison.versusCashOosCagrPercent)}>{signedPercent(result.comparison.versusCashOosCagrPercent)} 年化</b></div>
          </div>
        </article>
        <article className="rw-panel">
          <header className="rw-panel-head"><div><span>ANTI-OVERFIT</span><h3>防自欺检查</h3></div><ListChecks size={20} /></header>
          <ValidationList result={result} limit={4} />
          <button className="rw-text-link" onClick={() => onNavigate('research')}>查看完整审计 <ArrowRight size={14} /></button>
        </article>
      </section>

      <section className="rw-panel">
        <header className="rw-panel-head"><div><span>OPERATING SYSTEM</span><h3>八个入口都已接入可用内容</h3><p>所有模块围绕可追溯的真实回测或锁定审计工作，避免各页面各说各话。</p></div><Workflow size={20} /></header>
        <div className="rw-module-grid">{moduleCards.map(({ section, title, detail, icon: Icon, tone }) => <button key={section} className={tone} onClick={() => onNavigate(section)}><span><Icon size={19} /></span><div><b>{title}</b><small>{detail}</small></div><ArrowRight size={16} /></button>)}</div>
      </section>

      {overview && <section className="rw-panel">
        <header className="rw-panel-head"><div><span>MARKET FACTS</span><h3>最新公开行情事实</h3></div><Globe2 size={20} /></header>
        <div className="rw-mini-market">{overview.snapshots.map((snapshot) => <div key={snapshot.symbol}><span>{snapshot.name}</span><b>{snapshot.close === null ? '不可用' : snapshot.close.toLocaleString('zh-CN')}</b><em className={metricTone(snapshot.dailyChangePercent ?? 0)}>{snapshot.dailyChangePercent === null ? '—' : signedPercent(snapshot.dailyChangePercent)}</em><small>{snapshot.date ?? '未取得日期'} · {snapshot.provider ?? '无来源'}</small></div>)}</div>
      </section>}
    </div>
  );
}

const dataCategoryLabels: Record<DataFeedCategory, string> = {
  market_microstructure: '盘口与逐笔',
  licensed_research: '研报与事件',
  alternative_data: '另类数据',
  institutional_flow: '资金流与订单流',
};

const intelligenceCategoryLabels: Record<IntelligenceCategory, string> = {
  geopolitical: '战争与地缘',
  monetary_policy: '央行与宏观',
  regulation: '监管与政策',
  supply_chain: '供应链与灾害',
  company: 'ETF核心公司',
  market: '市场事件',
};

const intelligenceImpactLabels = {
  critical: '重大突发',
  high: '高影响',
  medium: '持续跟踪',
} as const;

type IntelligenceFilter = 'all' | IntelligenceCategory;

function relativeNewsTime(value: string) {
  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 60_000));
  if (elapsedMinutes < 1) return '刚刚';
  if (elapsedMinutes < 60) return `${elapsedMinutes} 分钟前`;
  if (elapsedMinutes < 1_440) return `${Math.floor(elapsedMinutes / 60)} 小时前`;
  return new Date(value).toLocaleDateString('zh-CN');
}

function IntelligenceWire({ feed, loading }: { feed: MarketIntelligenceFeed | null; loading: boolean }) {
  const [filter, setFilter] = useState<IntelligenceFilter>('all');
  const [query, setQuery] = useState('');
  const [days, setDays] = useState(30);
  const [priority, setPriority] = useState(false);
  const [primary, setPrimary] = useState(false);
  const [limit, setLimit] = useState(24);
  function resetSearch() {
    setFilter('all'); setQuery(''); setDays(30);
    setPriority(false); setPrimary(false); setLimit(24);
  }
  const filters: Array<{ id: IntelligenceFilter; label: string }> = [
    { id: 'all', label: '全部' },
    { id: 'geopolitical', label: '战争与地缘' },
    { id: 'monetary_policy', label: '央行' },
    { id: 'regulation', label: '监管' },
    { id: 'supply_chain', label: '供应链' },
    { id: 'company', label: '核心公司' },
    { id: 'market', label: '市场事件' },
  ];
  if (!feed) {
    return <section className="rw-intelligence-wire rw-intelligence-loading"><LoaderCircle className={loading ? 'spin' : ''} size={22} /><div><b>{loading ? '正在聚合全球事件与公司披露' : '情报流暂时不可用'}</b><p>行情和回测仍可独立使用；系统不会用旧标题伪装成最新新闻。</p></div></section>;
  }
  const matches = searchEvents(feed, { query, days, priority, primary });
  const results = matches.filter((item) => filter === 'all' || item.category === filter);
  const visibleItems = results.slice(0, limit);
  const availableSources = feed.sources.filter((source) => source.status === 'available').length;
  const criticalCount = feed.items.filter((item) => item.impact === 'critical').length;
  return (
    <section className="rw-intelligence-wire">
      <header className="rw-intelligence-head">
        <div><span><Radar size={13} />LIVE EVENT WIRE</span><h3>全球重大事件与 ETF 核心公司</h3><p>聚合战争、制裁、央行、监管、灾害、供应链以及大型成份公司公开消息；标题点击后直接核对原文。</p></div>
        <div className="rw-intelligence-health"><b>{availableSources}/{feed.sources.length}</b><span>来源在线</span><em>{criticalCount} 条重大突发</em></div>
      </header>
      <div className="rw-intelligence-meta">
        <span><RefreshCw size={12} />页面每 {feed.autoRefresh.clientPollSeconds} 秒同步</span>
        <span><Clock3 size={12} />服务端每 {feed.autoRefresh.serverIntervalMinutes} 分钟聚合</span>
        <span><Globe2 size={12} />{feed.trackedEntities.length} 家核心公司监控</span>
        <small>更新于 {new Date(feed.generatedAt).toLocaleString('zh-CN')}</small>
      </div>
      <details className="event-sources">
        <summary>核对数据来源 · {feed.sources.length - availableSources} 个暂不可用</summary>
        {feed.sources.map((source) => <div key={source.id}>{source.name} · {source.status === 'available' ? `${source.itemCount} 条` : '本轮刷新失败，列表可能含缓存'}</div>)}
      </details>
      <div className="event-search">
        <input type="search" aria-label="检索情报" placeholder="公司、来源或关键词，可用空格组合" value={query}
          onChange={(e) => { setQuery(e.target.value); setLimit(24); }} />
        <select aria-label="时间范围" value={days} onChange={(e) => { setDays(Number(e.target.value)); setLimit(24); }}>
          <option value={1}>24 小时</option><option value={7}>7 天</option><option value={30}>30 天</option>
        </select>
        <button aria-pressed={priority} onClick={() => { setPriority(!priority); setLimit(24); }}>重大及高影响</button>
        <button aria-pressed={primary} onClick={() => { setPrimary(!primary); setLimit(24); }}>官方及监管</button>
        <button onClick={resetSearch}>重置</button>
      </div>
      <div className="rw-intelligence-filters" role="group" aria-label="情报分类">
        {filters.map((item) => <button key={item.id} className={filter === item.id ? 'active' : ''} onClick={() => { setFilter(item.id); setLimit(24); }} aria-pressed={filter === item.id}>{item.label}<b>{item.id === 'all' ? matches.length : matches.filter((news) => news.category === item.id).length}</b></button>)}
      </div>
      <div className="rw-news-list">
        {visibleItems.length ? visibleItems.map((item) => (
          <article key={item.id} className={`rw-news-item ${item.impact}`}>
            <div className="rw-news-time"><b>{relativeNewsTime(item.publishedAt)}</b><span>{new Date(item.publishedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span></div>
            <div className="rw-news-copy"><div><em>{intelligenceImpactLabels[item.impact]}</em><span>{intelligenceCategoryLabels[item.category]}</span><small>{item.source}</small></div><a href={item.url} target="_blank" rel="noreferrer">{item.title}<ExternalLink size={13} /></a><p>{item.summary}</p>{item.entities.length > 0 && <footer>{item.entities.map((entity) => <span key={entity}>{entity}</span>)}</footer>}</div>
          </article>
        )) : <div className="rw-news-empty"><CheckCircle2 size={18} /><p>当前分类暂无新事件。系统不会为了填满列表重复旧新闻。</p></div>}
      </div>
      <div className="event-search">
        <span role="status">已显示 {visibleItems.length} / {results.length} 条</span>
        {limit < results.length && <button onClick={() => setLimit(limit + 24)}>加载更多</button>}
        {!results.length && <button onClick={resetSearch}>清除筛选</button>}
      </div>
      <footer className="rw-intelligence-disclosure"><AlertTriangle size={14} /><p>{feed.disclosure}</p></footer>
    </section>
  );
}

const dataStatusMeta: Record<DataFeedConnector['status'], { label: string; detail: string }> = {
  configured: { label: '已配置待验收', detail: '已检测到官方 API 配置，仍需字段与时效验收' },
  public_source: { label: '公开可核对', detail: '无需绕过登录或付费墙' },
  license_required: { label: '需订阅', detail: '需要供应商合同与 API 密钥' },
  private_unavailable: { label: '专有数据', detail: '公开网页无法合法重建' },
};

function DataCoveragePanel({ coverage }: { coverage: DataCoverage | null }) {
  if (!coverage) {
    return <section className="rw-data-center rw-data-center-loading"><LoaderCircle className="spin" size={20} /><div><b>正在检查授权数据连接</b><p>只检查服务端是否已配置，不读取或显示任何 API 密钥。</p></div></section>;
  }
  return (
    <section className="rw-data-center">
      <header className="rw-data-center-head">
        <div><span>DATA ENTITLEMENT CENTER</span><h3>专业数据接入中心</h3><p>公开源、商业授权和券商专有数据使用同一套状态口径；只有真正连通且可追溯的数据才会进入模型。</p></div>
        <small>检查时间 {new Date(coverage.generatedAt).toLocaleString('zh-CN')}</small>
      </header>
      <div className="rw-data-summary">
        <div><span>API 已配置待验收</span><b>{coverage.summary.configured}</b></div>
        <div><span>公开可核对</span><b>{coverage.summary.publicSources}</b></div>
        <div><span>等待商业授权</span><b>{coverage.summary.licenseRequired}</b></div>
        <div><span>无法公开获取</span><b>{coverage.summary.privateUnavailable}</b></div>
      </div>
      <div className="rw-feed-grid">
        {coverage.feeds.map((feed) => {
          const status = dataStatusMeta[feed.status];
          return (
            <article key={feed.id} className={`rw-feed-card ${feed.status}`}>
              <header><span>{dataCategoryLabels[feed.category]}</span><em title={status.detail}>{status.label}</em></header>
              <h4>{feed.name}</h4>
              <b>{feed.provider}</b>
              <dl><div><dt>频率</dt><dd>{feed.frequency}</dd></div><div><dt>覆盖</dt><dd>{feed.coverage}</dd></div></dl>
              <p>{feed.integrationNote}</p>
              <footer><span className={feed.signalReady ? 'ready' : 'blocked'}>{feed.signalReady ? '可进入当前数据管线' : feed.status === 'configured' ? '已配置，等待字段与时效验收' : feed.requiredConfigCount ? `需要 ${feed.requiredConfigCount} 项服务端授权配置` : '不允许进入信号'}</span><a href={feed.sourceUrl} target="_blank" rel="noreferrer">官方来源 <ExternalLink size={12} /></a></footer>
            </article>
          );
        })}
      </div>
      <div className="rw-data-guardrails"><ShieldCheck size={18} /><div><b>接入规则</b>{coverage.guardrails.map((rule) => <p key={rule}>{rule}</p>)}</div></div>
    </section>
  );
}

function MarketSection({ overview, dataCoverage, intelligence, intelligenceLoading, overviewLoading, onRefreshOverview, onRefreshIntelligence }: ResearchWorkspaceProps) {
  const weekendClosed = [0, 6].includes(new Date().getDay());
  const latestTradingDate = overview?.snapshots.map((item) => item.date).filter((value): value is string => Boolean(value)).sort().at(-1) ?? '尚未取得';
  return (
    <div className="rw-stack">
      <section className="rw-section-title"><div><span>GLOBAL MARKET INTELLIGENCE</span><h2>全球情报 · 突发事件、核心公司与真实行情</h2><p>新闻来自公开事件索引、监管披露和公司官方信息流；每条保留发布时间、来源和原文链接，不把未经证实的摘要直接变成交易指令。</p></div><button className="rw-secondary" onClick={() => void Promise.all([onRefreshOverview(), onRefreshIntelligence(true)])} disabled={overviewLoading || intelligenceLoading}>{overviewLoading || intelligenceLoading ? <LoaderCircle className="spin" size={15} /> : <RefreshCw size={15} />}刷新行情与新闻</button></section>
      <section className="rw-market-cadence" aria-label="行情数据频率">
        <div><Landmark size={16} /><span>市场状态<b>{weekendClosed ? '周末休市' : '交易日 · 非实时'}</b></span></div>
        <div><Clock3 size={16} /><span>数据频率<b>交易日日线</b></span></div>
        <div><RefreshCw size={16} /><span>刷新策略<b>10分钟缓存</b></span></div>
        <div><AlertTriangle size={16} /><span>实时状态<b>非盘中实时</b></span></div>
        <p>当前源最新交易日：{latestTradingDate}。后台每 {overview?.autoRefresh.intervalMinutes ?? 10} 分钟预热公开日线；页面刷新时间不等于成交时间，请以卡片日期为准。</p>
      </section>
      <IntelligenceWire feed={intelligence} loading={intelligenceLoading} />
      {overview ? <>
        <section className="rw-market-grid">
          {overview.snapshots.map((snapshot) => (
            <article key={snapshot.symbol} className={snapshot.status === 'available' ? '' : 'unavailable'}>
              <header><span>{snapshot.symbol}</span><em>{snapshot.provider ?? '数据不可用'}</em></header>
              <h3>{snapshot.name}</h3>
              <strong>{snapshot.close === null ? '—' : snapshot.close.toLocaleString('zh-CN')}</strong>
              <div className="rw-market-moves">
                <span>1 日<b className={metricTone(snapshot.dailyChangePercent ?? 0)}>{snapshot.dailyChangePercent === null ? '—' : signedPercent(snapshot.dailyChangePercent)}</b></span>
                <span>20 日<b className={metricTone(snapshot.twentyDayChangePercent ?? 0)}>{snapshot.twentyDayChangePercent === null ? '—' : signedPercent(snapshot.twentyDayChangePercent)}</b></span>
                <span>约 1 年<b className={metricTone(snapshot.oneYearChangePercent ?? 0)}>{snapshot.oneYearChangePercent === null ? '—' : signedPercent(snapshot.oneYearChangePercent)}</b></span>
              </div>
              <footer><span>{snapshot.date ?? snapshot.message ?? '未取得行情'}{snapshot.fetchedAt ? ` · 源更新 ${new Date(snapshot.fetchedAt).toLocaleString('zh-CN')}` : ''}</span>{snapshot.sourceUrl && <a href={snapshot.sourceUrl} target="_blank" rel="noreferrer">核对源数据 <ExternalLink size={12} /></a>}</footer>
            </article>
          ))}
        </section>
        <article className="rw-panel rw-disclosure"><ShieldCheck size={19} /><div><h3>数据边界</h3><p>{overview.disclosure}</p><small>本页生成时间：{new Date(overview.generatedAt).toLocaleString('zh-CN')}</small></div></article>
      </> : <EmptyResearch loading={overviewLoading} error={null} onRun={() => void onRefreshOverview()} />}
      <section className="rw-panel rw-research-links">
        <header className="rw-panel-head"><div><span>CONNECTED RESEARCH DESK</span><h3>公开与登录研究站点</h3><p>从 QuantPilot 打开外部研究页；外部账户独立登录，本应用不会读取或保存这些站点的密码。</p></div><ExternalLink size={20} /></header>
        <div>{marketResearchResources.map((resource) => (
          <a key={resource.name} href={resource.href} target="_blank" rel="noreferrer"><span>{resource.label}</span><b>{resource.name}</b><small>{resource.detail}</small><ExternalLink size={15} /></a>
        ))}</div>
      </section>
      <article className="rw-panel"><header className="rw-panel-head"><div><span>已接入</span><h3>统一市场目录</h3></div><Database size={20} /></header><ul className="rw-checklist"><li><CheckCircle2 />沪深300、中证500、上证50与黄金 ETF 日线</li><li><CheckCircle2 />标普500、纳指100、恒生科技与道琼斯 QDII ETF 日线</li><li><CheckCircle2 />恒生指数与道琼斯指数点位诊断</li><li><CheckCircle2 />在线源失败时使用带 SHA-256 校验的公开行情快照</li><li><CheckCircle2 />每条结果记录抓取时间、来源和快照截止日</li></ul></article>
      <DataCoveragePanel coverage={dataCoverage} />
    </div>
  );
}

function BacktestControls({ catalog, request, loading, onRequestChange, onRun }: ResearchWorkspaceProps) {
  const assets = catalog?.assets ?? fallbackAssets;
  const strategies = catalog?.strategies ?? fallbackStrategies;
  const update = <K extends keyof BacktestRequest>(key: K, value: BacktestRequest[K]) => {
    const next = { ...request, [key]: value };
    if (key === 'strategy' && value === 'industry_top2_6m_sma120') next.symbol = 'CSI300';
    onRequestChange(next);
  };
  const rotationSelected = request.strategy === 'industry_top2_6m_sma120';
  return (
    <article className="rw-panel rw-controls" data-tour="first-backtest">
      <header className="rw-panel-head"><div><span>REPRODUCIBLE BACKTEST</span><h3>回测设定</h3><p>参数不会被系统偷偷优化；你看到什么，服务器就按什么运行。</p></div><FlaskConical size={20} /></header>
      <div className="rw-form-grid">
        <label><span>{rotationSelected ? '市场风控代理' : '研究标的'}</span><select value={request.symbol} disabled={rotationSelected} onChange={(event) => update('symbol', event.target.value as BacktestRequest['symbol'])}>{assets.map((asset) => <option key={asset.symbol} value={asset.symbol}>{asset.name}</option>)}</select></label>
        <label><span>策略规则</span><select value={request.strategy} onChange={(event) => update('strategy', event.target.value as BacktestRequest['strategy'])}>{strategies.map((strategy) => <option key={strategy.id} value={strategy.id}>{strategy.name}</option>)}</select></label>
        <label><span>开始日期</span><input type="date" value={request.startDate} onChange={(event) => update('startDate', event.target.value)} /></label>
        <label><span>结束日期</span><input type="date" value={request.endDate} onChange={(event) => update('endDate', event.target.value)} /></label>
        <label><span>虚拟本金（元）</span><input type="number" min="10000" max="100000000" step="10000" value={request.initialCapital} onChange={(event) => update('initialCapital', Number(event.target.value))} /></label>
        <label><span>现金年化基准（%）</span><input type="number" min="0" max="15" step="0.1" value={request.cashYieldPercent} onChange={(event) => update('cashYieldPercent', Number(event.target.value))} /></label>
        <label><span>手续费（bp/次）</span><input type="number" min="0" max="100" value={request.feeBps} onChange={(event) => update('feeBps', Number(event.target.value))} /></label>
        <label><span>滑点（bp/次）</span><input type="number" min="0" max="200" value={request.slippageBps} onChange={(event) => update('slippageBps', Number(event.target.value))} /></label>
      </div>
      <div className="rw-control-foot"><p><ShieldCheck size={14} />{rotationSelected ? '沪深300固定为120日风控代理；十行业池、126日动量、前2名和月末频率不可事后改动。' : '信号延迟、70/30 样本外拆分和基准对照不能关闭。'}</p><button className="rw-primary" onClick={() => void onRun()} disabled={loading}>{loading ? <LoaderCircle className="spin" size={16} /> : <PlayCircle size={16} />}{loading ? '正在计算' : '运行真实回测'}</button></div>
    </article>
  );
}

function EarningsPanel({ feed, loading, onRefresh }: { feed: EarningsFeed | null; loading: boolean; onRefresh: () => void }) {
  if (!feed) {
    return <section className="rw-earnings rw-earnings-loading"><LoaderCircle className={loading ? 'spin' : ''} size={21} /><div><b>{loading ? '正在同步指数核心公司财报' : '财报追踪暂时不可用'}</b><p>回测不依赖财报接口；系统不会用旧数据填充最新财报。</p></div></section>;
  }
  return (
    <section className="rw-earnings">
      <header className="rw-earnings-head">
        <div><span><FileText size={13} />INDEX EARNINGS WATCH</span><h3>{feed.indexLabel} · 核心公司财报</h3><p>指数切换后自动换成对应公司；美国申报自动同步，港股与 A 股保留交易所和公司 IR 原文入口。</p></div>
        <button className="rw-secondary" onClick={onRefresh} disabled={loading}>{loading ? <LoaderCircle className="spin" size={14} /> : <RefreshCw size={14} />}刷新财报</button>
      </header>
      <div className="rw-earnings-meta"><span>自动取得<b>{feed.availableCount}</b></span><span>公开入口<b>{feed.publicLinkCount}</b></span><span>跟踪公司<b>{feed.companies.length}</b></span><small>更新于 {new Date(feed.generatedAt).toLocaleString('zh-CN')} · 每 {feed.autoRefresh.intervalMinutes} 分钟检查</small></div>
      {feed.companies.length ? <div className="rw-earnings-grid">
        {feed.companies.map((company) => (
          <article key={company.ticker} className={`rw-earnings-company ${company.status}`}>
            <header><div><span>{company.ticker}</span><h4>{company.name}</h4></div><em>{company.status === 'available' ? '已同步' : company.status === 'public_link' ? '官方入口' : '暂不可用'}</em></header>
            {company.latestReport ? <div className="rw-latest-filing"><b>{company.latestReport.form}</b><span>申报 {company.latestReport.filedAt}</span><small>报告期 {company.latestReport.reportPeriod ?? '未标注'}</small><a href={company.latestReport.url} target="_blank" rel="noreferrer">打开 SEC 原文 <ExternalLink size={12} /></a></div> : <p>{company.message}</p>}
            <footer><a href={company.disclosureUrl} target="_blank" rel="noreferrer">交易所披露 <ExternalLink size={11} /></a><a href={company.officialUrl} target="_blank" rel="noreferrer">公司 IR <ExternalLink size={11} /></a></footer>
          </article>
        ))}
      </div> : <div className="rw-earnings-empty"><FileText size={18} /><p>该标的不对应公司财报，或当前尚未配置经核验的核心公司清单；系统不会用未经确认的成分股填充。</p></div>}
      <div className="rw-earnings-disclosure"><ShieldCheck size={15} /><p>{feed.disclosure}</p></div>
    </section>
  );
}

function ResearchSection(props: ResearchWorkspaceProps) {
  const { result, loading, error } = props;
  return (
    <div className="rw-stack">
      <section className="rw-section-title"><div><span>STRATEGY LAB</span><h2>策略实验室 · 真实行情、因子分析与防过拟合审计</h2><p>默认十年区间。系统不会为了跑赢黄金自动移动开始日期、筛选参数或删除难看的阶段。</p></div></section>
      <StrategyTemplateRail request={props.request} onRequestChange={props.onRequestChange} onRun={props.onRun} />
      <BacktestControls {...props} />
      <EarningsPanel feed={props.earnings} loading={props.earningsLoading} onRefresh={() => void props.onRefreshEarnings(props.request.symbol, true)} />
      {!result ? <EmptyResearch loading={loading} error={error} onRun={() => void props.onRun()} /> : <>
        <SourceStrip result={result} />
        {props.request.symbol.endsWith('_QDII') && (
          <article className="rw-qdi-scope"><AlertTriangle size={17} /><div><b>回撤口径：人民币 QDII ETF 前复权收盘价</b><p>它同时受到境外指数、人民币汇率、基金跟踪误差与场内溢折价影响，不等于底层指数的原币回撤。全区间与样本外结果已分开列示。</p></div></article>
        )}
        {result.asset.assetType === 'index' && (
          <article className="rw-qdi-scope"><AlertTriangle size={17} /><div><b>指数诊断口径：不可直接交易</b><p>当前使用恒生或道琼斯指数点位计算收益和回撤，不代表可以买到该指数，也不含基金费用、汇率、溢价或实际成交。</p></div></article>
        )}
        <section className="rw-metric-grid">
          <MetricCard label="全区间年化" value={signedPercent(result.metrics.full.cagrPercent)} detail={`总收益 ${signedPercent(result.metrics.full.totalReturnPercent)}`} tone={metricTone(result.metrics.full.cagrPercent)} />
          <MetricCard label="样本外年化" value={signedPercent(result.metrics.outOfSample.cagrPercent)} detail={`${result.data.outOfSampleDays} 个交易日`} tone={metricTone(result.metrics.outOfSample.cagrPercent)} />
          <MetricCard label="全区间最大回撤" value={`-${result.metrics.full.maxDrawdownPercent}%`} detail={`${result.metrics.full.maxDrawdownPeakDate ?? '—'} 至 ${result.metrics.full.maxDrawdownTroughDate ?? '—'} · 样本外 -${result.metrics.outOfSample.maxDrawdownPercent}%`} tone="negative" />
          <MetricCard label="样本外 Sharpe" value={result.metrics.outOfSample.sharpe.toFixed(2)} detail={`波动率 ${result.metrics.outOfSample.volatilityPercent}%`} />
        </section>
        <RotationAnalysisPanel result={result} />
        <section className="rw-panel rw-chart-panel" data-tour="result-explanation"><header className="rw-panel-head"><div><span>EQUITY CURVE</span><h3>全历史净值与样本外分界</h3></div><LineChart size={20} /></header><EquityChart result={result} /></section>
        <MarketPriceChart result={result} />
        <FactorAnalysisPanel result={result} />
        <section className="rw-panel" data-tour="benchmark-comparison"><header className="rw-panel-head"><div><span>BASELINE TEST</span><h3>最后 30% 样本外：谁真正更好？</h3></div><Scale size={20} /></header><MetricsTable result={result} /><div className="rw-honest-line"><AlertOctagon size={18} /><p>{result.comparison.honestConclusion}</p></div></section>
        <section className="rw-two-col">
          <article className="rw-panel" data-tour="strategy-health"><header className="rw-panel-head"><div><span>ANTI-OVERFIT REPORT</span><h3>反过拟合检查</h3></div><ShieldCheck size={20} /></header><ValidationList result={result} /></article>
          <article className="rw-panel"><header className="rw-panel-head"><div><span>PARAMETER NEIGHBORHOOD</span><h3>邻近参数稳定性</h3></div><Gauge size={20} /></header>
            {result.sensitivity.length ? <div className="rw-table-wrap"><table className="rw-table"><thead><tr><th>参数</th><th>样本外年化</th><th>总收益</th><th>最大回撤</th></tr></thead><tbody>{result.sensitivity.map((item) => <tr key={item.label} className={item.selected ? 'selected' : ''}><td>{item.label}{item.selected ? ' · 当前' : ''}</td><td className={metricTone(item.outOfSampleCagrPercent)}>{signedPercent(item.outOfSampleCagrPercent)}</td><td>{signedPercent(item.outOfSampleReturnPercent)}</td><td>-{item.outOfSampleMaxDrawdownPercent}%</td></tr>)}</tbody></table></div> : <div className="rw-not-applicable"><CheckCircle2 size={20} /><p>该策略没有连续均线参数，因此不伪造参数敏感性图；仍需审查标的和日期选择偏差。</p></div>}
          </article>
        </section>
        <section className="rw-panel" data-tour="execution-audit"><header className="rw-panel-head"><div><span>METHODOLOGY</span><h3>如何复现这次结果</h3></div><ListChecks size={20} /></header><ol className="rw-method-list">{result.methodology.map((item) => <li key={item}>{item}</li>)}</ol></section>
      </>}
    </div>
  );
}

type AuditExplanationLayer = 'simple' | 'plain' | 'professional';

function EtfAuditSection({ mode }: ResearchWorkspaceProps) {
  const [layer, setLayer] = useState<AuditExplanationLayer>(
    mode === 'beginner' ? 'simple' : mode === 'advanced' ? 'plain' : 'professional',
  );
  const candidate = etfAuditResult.comparisons.find((item) => item.candidate)!;
  const gold = etfAuditResult.comparisons.find((item) => item.name === '黄金ETF持有')!;
  const equalWeight = etfAuditResult.comparisons.find((item) => item.name === 'ETF池等权')!;
  const passedGates = etfAuditResult.gates.filter((gate) => gate.passed).length;
  const comparisonMaximum = Math.max(...etfAuditResult.comparisons.map((item) => item.ending));
  const explanation = layer === 'simple'
    ? `结论：不采用。1万元最后约剩${Math.round(candidate.ending).toLocaleString('zh-CN')}元，而同期黄金约为${Math.round(gold.ending).toLocaleString('zh-CN')}元。`
    : layer === 'plain'
      ? etfAuditResult.smallConclusion
      : `专业裁决：最终参数在查看2023—2026结果前已冻结，最终期只运行${etfAuditResult.finalTestRuns}次。CAGR -1.74%、最大回撤25.57%、Sharpe -0.12；11项预注册门禁仅4项通过，simulation_gate_passed=${String(etfAuditResult.simulationGatePassed)}。邻域参数转正不能用于事后翻盘。`;

  return (
    <div className="rw-stack rw-audit">
      <section className="rw-audit-hero">
        <div>
          <span className="rw-eyebrow"><ClipboardCheck size={14} />LOCKED OUT-OF-SAMPLE AUDIT · 2026-07-17</span>
          <h2>{etfAuditResult.title}</h2>
          <p>{explanation}</p>
          <div className="rw-explanation-tabs" role="group" aria-label="结果解释层级">
            {([
              ['simple', '一句话'],
              ['plain', '白话解释'],
              ['professional', '专业证据'],
            ] as const).map(([value, label]) => (
              <button key={value} className={layer === value ? 'active' : ''} onClick={() => setLayer(value)}>{label}</button>
            ))}
          </div>
        </div>
        <aside>
          <span>最终门禁</span>
          <strong>{passedGates} / {etfAuditResult.gates.length}</strong>
          <p>未达到模拟盘最低证据标准</p>
          <b><LockKeyhole size={15} />模拟盘与真实账户均禁止</b>
        </aside>
      </section>

      <section className="rw-audit-privacy"><LockKeyhole size={16} /><div><b>这份研究默认仅你本人可见</b><span>没有公开分享开关；平台待核实项不包含账号、密码、验证码或会话信息。</span></div></section>

      <section className="rw-audit-periods">
        {etfAuditResult.periods.map((period, index) => (
          <article key={period.label}><span>0{index + 1}</span><div><b>{period.label}</b><strong>{period.range}</strong><p>{period.note}</p></div></article>
        ))}
      </section>

      <section className="rw-metric-grid">
        <MetricCard label="锁定策略最终金额" value={formatCurrency(candidate.ending)} detail="1万元、整手交易、含最低佣金和滑点" tone="negative" />
        <MetricCard label="锁定策略年化" value={signedPercent(candidate.cagr)} detail={`累计收益 ${signedPercent(candidate.total)}`} tone="negative" />
        <MetricCard label="黄金最终金额" value={formatCurrency(gold.ending)} detail={`比锁定策略多 ${formatCurrency(gold.ending - candidate.ending)}`} tone="gold" />
        <MetricCard label="ETF池等权最终金额" value={formatCurrency(equalWeight.ending)} detail={`最大回撤 ${equalWeight.drawdown.toFixed(2)}%`} tone="positive" />
      </section>

      <section className="rw-panel">
        <header className="rw-panel-head"><div><span>FAIR 10K RESET</span><h3>同一起点的公平对照</h3><p>全部方案从1万元、同一最终区间重新开始。复杂策略不能只和自己过去比较。</p></div><Scale size={20} /></header>
        <div className="rw-audit-bars">
          {etfAuditResult.comparisons.map((item) => (
            <div key={item.name} className={item.candidate ? 'candidate' : ''}>
              <span>{item.name}</span>
              <div><i style={{ width: `${Math.max(3, item.ending / comparisonMaximum * 100)}%` }} /></div>
              <b className={metricTone(item.total)}>{formatCurrency(item.ending)}</b>
              <small>{signedPercent(item.cagr)} 年化</small>
            </div>
          ))}
        </div>
        <div className="rw-table-wrap"><table className="rw-table rw-audit-table"><thead><tr><th>方案</th><th>累计收益</th><th>年化</th><th>最大回撤</th><th>Sharpe</th><th>交易摩擦</th></tr></thead><tbody>{etfAuditResult.comparisons.map((item) => <tr key={item.name} className={item.candidate ? 'selected rejected' : ''}><td>{item.name}{item.candidate ? '（锁定）' : ''}</td><td className={metricTone(item.total)}>{signedPercent(item.total)}</td><td className={metricTone(item.cagr)}>{signedPercent(item.cagr)}</td><td className="negative">-{item.drawdown.toFixed(2)}%</td><td>{item.sharpe.toFixed(2)}</td><td>{formatCurrency(item.friction)}</td></tr>)}</tbody></table></div>
      </section>

      <section className="rw-two-col rw-audit-evidence">
        <article className="rw-panel">
          <header className="rw-panel-head"><div><span>PRE-REGISTERED GATES</span><h3>11项模拟盘门禁</h3><p>结果出来后不能修改合格线。</p></div><ListChecks size={20} /></header>
          <div className="rw-audit-gates">{etfAuditResult.gates.map((gate) => <div key={gate.name} className={gate.passed ? 'pass' : 'fail'}><span>{gate.passed ? <CheckCircle2 size={15} /> : <AlertOctagon size={15} />}</span><div><b>{gate.name}</b><small>{gate.evidence}</small></div><em>{gate.passed ? '通过' : '失败'}</em></div>)}</div>
        </article>
        <div className="rw-stack rw-audit-side">
          <article className="rw-panel rw-parameter-trap"><header className="rw-panel-head"><div><span>PARAMETER FRAGILITY</span><h3>最危险的证据：参数悬崖</h3></div><Gauge size={20} /></header><p>90/180和150/220两个邻域年化为正，锁定的120/200却是负数。它说明结果依赖非常具体的参数点，不说明应该改用表现更好的邻域。</p><div>{etfAuditResult.stress.slice(4).map((item) => <span key={item.name} className={item.name.startsWith('锁定') ? 'locked' : ''}><b>{item.name}</b><strong className={metricTone(item.cagr)}>{signedPercent(item.cagr)}</strong><small>回撤 {item.drawdown.toFixed(2)}%</small></span>)}</div></article>
          <article className="rw-panel"><header className="rw-panel-head"><div><span>MARKET REGIMES</span><h3>它只在什么市场有效？</h3></div><TrendingDown size={20} /></header><div className="rw-regime-grid">{etfAuditResult.regimes.map((item) => <div key={item.name}><span>{item.name}</span><b className={metricTone(item.cagr)}>{signedPercent(item.cagr)}</b><small>{item.detail}</small></div>)}</div></article>
        </div>
      </section>

      <section className="rw-panel">
        <header className="rw-panel-head"><div><span>COST & DELAY STRESS</span><h3>成本增加和晚一天成交</h3><p>只要现实摩擦变差，亏损就继续扩大。</p></div><Activity size={20} /></header>
        <div className="rw-audit-stress">{etfAuditResult.stress.slice(0, 4).map((item) => <article key={item.name}><span>{item.name}</span><strong className={metricTone(item.cagr)}>{signedPercent(item.cagr)}</strong><small>CAGR</small><p>最大回撤 {item.drawdown.toFixed(2)}%</p></article>)}</div>
      </section>

      <section className="rw-two-col">
        <article className="rw-panel"><header className="rw-panel-head"><div><span>ELIGIBLE UNIVERSE</span><h3>1万元可交易ETF池</h3><p>一手成本按最终日附近价格估算。</p></div><Database size={20} /></header><div className="rw-pool-list">{etfAuditResult.pool.map((item) => <div key={item.code}><b>{item.code}</b><span>{item.name}</span><small>{item.assetClass}</small><strong>约 {item.lotCost}元/手</strong></div>)}</div></article>
        <article className="rw-panel rw-open-items"><header className="rw-panel-head"><div><span>PLATFORM VERIFICATION</span><h3>聚宽仍待核实，不冒充完成</h3></div><FileWarning size={20} /></header><ul>{etfAuditResult.blockers.map((item) => <li key={item}>{item}</li>)}</ul><div><ShieldCheck size={16} /><p>无论平台复核结果如何，独立最终门禁失败已经足以禁止创建模拟盘。</p></div></article>
      </section>
    </div>
  );
}

function CommitteeSection({ result, loading, error, onRun }: ResearchWorkspaceProps) {
  if (!result) return <EmptyResearch loading={loading} error={error} onRun={() => void onRun()} />;
  return (
    <div className="rw-stack">
      <section className="rw-section-title"><div><span>INVESTMENT COMMITTEE</span><h2>投资委员会 · 先摆证据，再下结论</h2><p>当前是规则化证据审阅，不冒充拥有内幕数据的“万能 AI”。每个角色只能引用本次真实回测中可追溯的指标。</p></div></section>
      <SourceStrip result={result} />
      <ResearchWorkflowPanel result={result} />
      <section className="rw-committee-grid">{result.committee.map((view) => <article key={view.role} className={view.stance}><header><span>{view.role}</span><em>{view.stance === 'support' ? '支持继续研究' : view.stance === 'challenge' ? '提出反对' : '证据不足'}</em></header><h3>{view.conclusion}</h3><p>{view.evidence}</p></article>)}</section>
      <section className={`rw-panel rw-decision ${result.verdict.level}`}><div><span>委员会最终裁决</span><h3>{result.verdict.title}</h3><p>{result.verdict.detail}</p></div><b><LockKeyhole size={16} />不允许真钱自动交易</b></section>
      <section className="rw-two-col"><article className="rw-panel"><header className="rw-panel-head"><div><span>支持证据</span><h3>当前能确认的事实</h3></div><CheckCircle2 size={20} /></header><ul className="rw-evidence-list"><li>使用 {result.data.tradingDays} 个真实交易日</li><li>样本外 Sharpe 为 {result.metrics.outOfSample.sharpe}</li><li>已扣估算交易成本 {compactCurrency(result.execution.estimatedTotalCost)}</li><li>信号执行遵守至少一日延迟</li></ul></article><article className="rw-panel"><header className="rw-panel-head"><div><span>反对证据</span><h3>仍可能错在哪里</h3></div><AlertTriangle size={20} /></header><ul className="rw-evidence-list warning">{result.data.qualityWarnings.map((warning) => <li key={warning}>{warning}</li>)}<li>尚未完成跨国家和滚动窗口复现</li></ul></article></section>
    </div>
  );
}

function PortfolioSection(props: ResearchWorkspaceProps) {
  const { result, loading, error, request, onRun } = props;
  const runAllocation = () => void onRun({ ...request, symbol: 'CSI300', strategy: 'monthly_50_30_20' });
  return (
    <div className="rw-stack">
      <section className="rw-section-title"><div><span>PORTFOLIO BRAIN</span><h2>组合管理 · 不把所有风险押在一条曲线上</h2><p>第一版提供可复现的 50% 沪深300、30% 黄金、20% 现金月度再平衡，并始终与三个简单基准比较。</p></div><button className="rw-primary" disabled={loading} onClick={runAllocation}>{loading ? <LoaderCircle className="spin" size={15} /> : <PlayCircle size={15} />}运行 50/30/20 组合</button></section>
      <section className="rw-allocation-grid"><article className="rw-panel rw-allocation-card"><div className="rw-donut"><span>80%<small>风险资产</small></span></div><div className="rw-allocation-legend"><p><i className="asset" />沪深300<b>50%</b></p><p><i className="gold" />黄金 ETF<b>30%</b></p><p><i className="cash" />现金<b>20%</b></p></div></article><article className="rw-panel"><header className="rw-panel-head"><div><span>固定纪律</span><h3>组合不是收益拼图</h3></div><Workflow size={20} /></header><ul className="rw-checklist"><li><CheckCircle2 />权重在回测前固定，不按结果优化</li><li><CheckCircle2 />每月首个交易日收盘再平衡</li><li><CheckCircle2 />对每次再平衡收取手续费和滑点</li><li><CheckCircle2 />黄金下跌时也不会从图中删掉</li></ul></article></section>
      {!result ? <EmptyResearch loading={loading} error={error} onRun={runAllocation} /> : <>
        {result.strategy.id !== 'monthly_50_30_20' && <article className="rw-panel rw-context-note"><AlertTriangle size={17} /><p>当前显示的是“{result.strategy.name}”最近结果。点击上方按钮后，将用同一十年区间运行固定多资产组合。</p></article>}
        <section className="rw-panel"><header className="rw-panel-head"><div><span>PORTFOLIO VS SIMPLE</span><h3>当前结果与简单方案对照</h3></div><Scale size={20} /></header><MetricsTable result={result} /></section>
        <section className="rw-panel rw-chart-panel"><EquityChart result={result} compact /></section>
      </>}
    </div>
  );
}

function RiskSection({ result, loading, error, onRun, sandbox, sandboxSaving, onSandboxChange }: ResearchWorkspaceProps) {
  const [capital, setCapital] = useState(100_000);
  if (!result) return <EmptyResearch loading={loading} error={error} onRun={() => void onRun()} />;
  const oos = result.metrics.outOfSample;
  const drawdownLoss = capital * oos.maxDrawdownPercent / 100;
  const updateSandbox = (patch: Partial<SandboxSettings>) => onSandboxChange({ ...sandbox, ...patch, virtualOnly: true, realTradingEnabled: false, updatedAt: new Date().toISOString() });
  return (
    <div className="rw-stack">
      <section className="rw-section-title"><div><span>RISK COMMAND</span><h2>风险指挥中心 · 分清历史事实与假设冲击</h2><p>最大回撤来自真实历史路径；压力情景是明确标注的假设计算，两者不会混在一起。</p></div></section>
      <section className="rw-metric-grid"><MetricCard label="样本外最大回撤" value={`-${oos.maxDrawdownPercent}%`} detail={`真实历史 · ${oos.maxDrawdownDays} 个交易日水下`} tone="negative" /><MetricCard label="样本外最差单日" value={signedPercent(oos.worstDayPercent)} detail="真实日线结果" tone="negative" /><MetricCard label="样本外波动率" value={`${oos.volatilityPercent}%`} detail={`Sharpe ${oos.sharpe}`} /><MetricCard label="最后仓位" value={`${result.curve.at(-1)?.positionPercent ?? 0}%`} detail="决定假设情景的风险暴露" /></section>
      <section className="rw-two-col">
        <article className="rw-panel" data-tour="risk-translator"><header className="rw-panel-head"><div><span>RISK TRANSLATOR</span><h3>把回撤翻译成金额</h3></div><Scale size={20} /></header><div className="rw-capital-presets">{[10_000, 100_000, 1_000_000].map((value) => <button key={value} className={capital === value ? 'active' : ''} onClick={() => setCapital(value)}>{value / 10_000} 万</button>)}</div><input className="rw-slider" type="range" min="10000" max="1000000" step="10000" value={capital} onChange={(event) => setCapital(Number(event.target.value))} /><div className="rw-risk-story"><TrendingDown size={24} /><p>若投入 <b>{formatCurrency(capital)}</b>，按样本外真实最大回撤 {oos.maxDrawdownPercent}%，历史最难受阶段约会暂时亏损 <strong>{formatCurrency(drawdownLoss)}</strong>，账户约剩 {formatCurrency(capital - drawdownLoss)}。</p></div></article>
        <article className="rw-panel"><header className="rw-panel-head"><div><span>HISTORICAL DRAWDOWN</span><h3>真实回撤曲线</h3></div><TrendingDown size={20} /></header><Suspense fallback={<div className="rw-chart-loading" style={{ height: 260 }}><LoaderCircle className="spin" size={20} />正在加载图表</div>}><LightChart height={260} option={{ animation: false, grid: { left: 15, right: 14, top: 18, bottom: 28, containLabel: true }, tooltip: { trigger: 'axis' }, xAxis: { type: 'category', data: result.curve.map((point) => point.date), axisLabel: { color: '#71847c', hideOverlap: true }, axisLine: { lineStyle: { color: '#34443e' } } }, yAxis: { type: 'value', max: 0, axisLabel: { color: '#71847c', formatter: '{value}%' }, splitLine: { lineStyle: { color: 'rgba(115,138,129,.12)' } } }, series: [{ type: 'line', data: result.curve.map((point) => point.drawdownPercent), showSymbol: false, lineStyle: { color: '#ff8979' }, areaStyle: { color: 'rgba(255,137,121,.12)' } }] }} /></Suspense></article>
      </section>
      <section className="rw-panel"><header className="rw-panel-head"><div><span>HYPOTHETICAL STRESS</span><h3>假设压力情景</h3><p>以下不是历史回测，也不是预测；只是按最后仓位做静态冲击计算。</p></div><ShieldAlert size={20} /></header><div className="rw-stress-grid">{result.stressTests.map((test) => <article key={test.name}><span>假设情景</span><h4>{test.name}</h4><strong>-{test.estimatedLossPercent}%</strong><b>{compactCurrency(test.estimatedLossAmount)}</b><p>{test.assumptions}</p></article>)}</div></section>
      <section className={`rw-panel rw-sandbox ${sandbox.emergencyPaused ? 'paused' : ''}`} data-tour="safety-sandbox"><header className="rw-panel-head"><div><span>SAFETY SANDBOX</span><h3>模拟安全总开关</h3><p>个人研究默认私有，真实交易永久默认关闭。</p></div><b><ShieldCheck size={15} />仅虚拟资金</b></header><div className="rw-sandbox-grid"><div><span>虚拟资金</span><strong>{formatCurrency(sandbox.virtualCapital)}</strong></div><div><span>单次上限</span><strong>{sandbox.maxSingleTradePct}%</strong><p>{[5, 10, 20].map((value) => <button key={value} disabled={sandboxSaving} className={sandbox.maxSingleTradePct === value ? 'active' : ''} onClick={() => void updateSandbox({ maxSingleTradePct: value })}>{value}%</button>)}</p></div><div><span>单日亏损线</span><strong>{sandbox.maxDailyLossPct}%</strong><p>{[1, 3, 5].map((value) => <button key={value} disabled={sandboxSaving} className={sandbox.maxDailyLossPct === value ? 'active' : ''} onClick={() => void updateSandbox({ maxDailyLossPct: value })}>{value}%</button>)}</p></div><div><span>真实交易</span><strong className="negative">关闭</strong></div></div><button className={`rw-emergency ${sandbox.emergencyPaused ? 'resume' : ''}`} disabled={sandboxSaving} onClick={() => void updateSandbox({ emergencyPaused: !sandbox.emergencyPaused })}>{sandbox.emergencyPaused ? <PlayCircle size={17} /> : <PauseCircle size={17} />}{sandbox.emergencyPaused ? '恢复虚拟模拟' : '立即暂停全部模拟'}</button></section>
    </div>
  );
}

function ExecutionSection(props: ResearchWorkspaceProps) {
  const { result, loading, error, onRun } = props;
  return (
    <div className="rw-stack">
      <section className="rw-section-title"><div><span>SIMULATION & EXECUTION</span><h2>模拟与执行 · 收益必须经过交易摩擦</h2><p>没有券商连接，也不会发送订单。这里展示信号日期、执行日期、换手和估算成本，为未来数字孪生做审计底稿。</p></div></section>
      <BacktestControls {...props} />
      {!result ? <EmptyResearch loading={loading} error={error} onRun={() => void onRun()} /> : <>
        <section className="rw-metric-grid"><MetricCard label="交易次数" value={String(result.execution.tradeCount)} detail="含建仓与再平衡" /><MetricCard label="累计换手" value={`${result.execution.totalTurnoverPercent}%`} detail="按单边成交金额估算" /><MetricCard label="估算总成本" value={compactCurrency(result.execution.estimatedTotalCost)} detail={`${result.execution.feeBps} bp 手续费 + ${result.execution.slippageBps} bp 滑点`} tone="negative" /><MetricCard label="实盘连接" value="关闭" detail="没有 API 密钥、没有订单发送" tone="negative" /></section>
        <section className="rw-two-col"><article className="rw-panel"><header className="rw-panel-head"><div><span>SIGNAL POLICY</span><h3>信号如何产生</h3></div><Radar size={20} /></header><p className="rw-policy-text">{result.execution.signalRule}</p></article><article className="rw-panel"><header className="rw-panel-head"><div><span>EXECUTION POLICY</span><h3>什么时候成交</h3></div><Activity size={20} /></header><p className="rw-policy-text">{result.execution.executionRule}</p></article></section>
        <section className="rw-panel"><header className="rw-panel-head"><div><span>TRADE LEDGER</span><h3>最近交易审计日志</h3><p>信号日必须早于执行日（期初固定建仓除外）。</p></div><TableProperties size={20} /></header><div className="rw-table-wrap"><table className="rw-table"><thead><tr><th>执行日</th><th>信号日</th><th>动作</th><th>价格</th><th>仓位变化</th><th>换手</th><th>估算成本</th></tr></thead><tbody>{result.trades.slice(-40).reverse().map((trade, index) => <tr key={`${trade.date}-${index}`}><td>{trade.date}</td><td>{trade.signalDate}</td><td><span className={`rw-action ${trade.action}`}>{trade.action === 'buy' ? '买入' : trade.action === 'sell' ? '卖出' : '再平衡'}</span></td><td>{trade.price.toFixed(2)}</td><td>{trade.positionBeforePercent.toFixed(1)}% → {trade.positionAfterPercent.toFixed(1)}%</td><td>{trade.turnoverPercent.toFixed(2)}%</td><td>{formatCurrency(trade.estimatedCost)}</td></tr>)}</tbody></table></div></section>
        <article className="rw-panel rw-locked-real"><LockKeyhole size={24} /><div><h3>真实交易没有被悄悄打开</h3><p>接入真实账户将是单独阶段：需要券商适配、只读验证、订单二次确认、单日损失线、异常熔断与人工总开关。当前版本不保存券商密钥，也不会发送任何订单。</p></div></article>
      </>}
    </div>
  );
}

export default function ResearchWorkspace(props: ResearchWorkspaceProps) {
  if (props.section === 'dashboard') return <DashboardSection {...props} />;
  if (props.section === 'market') return <MarketSection {...props} />;
  if (props.section === 'committee') return <CommitteeSection {...props} />;
  if (props.section === 'research') return <ResearchSection {...props} />;
  if (props.section === 'etf-audit') return <EtfAuditSection {...props} />;
  if (props.section === 'cross-border') return <CrossBorderSection request={props.request} onRequestChange={props.onRequestChange} onRun={props.onRun} onNavigate={props.onNavigate} />;
  if (props.section === 'portfolio') return <PortfolioSection {...props} />;
  if (props.section === 'risk') return <RiskSection {...props} />;
  if (props.section === 'execution') return <ExecutionSection {...props} />;
  return <div className="rw-stack"><section className="rw-section-title"><div><span>LEARNING SANDBOX</span><h2>教学练习 · 与正式研究严格分开</h2><p>这里的合成路径只用于学习按钮和风险概念，不进入真实回测结论，也不会出现在分享报告中。</p></div></section>{props.learningContent}</div>;
}
