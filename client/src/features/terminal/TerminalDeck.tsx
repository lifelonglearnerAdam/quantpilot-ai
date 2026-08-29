import { useEffect, useState } from 'react';
import {
  Activity,
  BrainCircuit,
  ClipboardCheck,
  FlaskConical,
  Globe2,
  ShieldAlert,
  WalletCards,
} from 'lucide-react';

import type { ResearchCatalog } from '@client/src/api/market-research';
import type { WorkspaceSection } from '@client/src/features/research-workspace/ResearchWorkspace';
import DeckIntelligenceRail from '@client/src/features/terminal/DeckIntelligenceRail';
import DeckMainChart from '@client/src/features/terminal/DeckMainChart';
import DeckMetricsStrip from '@client/src/features/terminal/DeckMetricsStrip';
import { buildResearchStatusSnapshot } from '@client/src/features/research-workspace/research-status';
import { buildSignalQualityCard } from '@client/src/features/research-workspace/signal-quality';
import DeckTradeTape from '@client/src/features/terminal/DeckTradeTape';
import FreshnessBadge from '@client/src/features/terminal/FreshnessBadge';
import WatchlistPanel from '@client/src/features/terminal/WatchlistPanel';
import type {
  BacktestRequest,
  BacktestResult,
  MarketIntelligenceFeed,
  MarketOverview,
  MarketSymbol,
} from '@shared/market-research.interface';
import './terminal.css';

export interface TerminalDeckProps {
  result: BacktestResult | null;
  overview: MarketOverview | null;
  intelligence: MarketIntelligenceFeed | null;
  intelligenceLoading: boolean;
  catalog: ResearchCatalog | null;
  request: BacktestRequest;
  loading: boolean;
  overviewLoading: boolean;
  onRequestChange: (next: BacktestRequest) => void;
  onRun: (override?: BacktestRequest) => Promise<void>;
  onNavigate: (section: WorkspaceSection) => void;
  onRefreshOverview: () => Promise<void>;
  selectedSymbol?: MarketSymbol | string;
  onSelectedSymbolChange?: (symbol: MarketSymbol) => void;
  onTradeSymbol?: (symbol: MarketSymbol) => void;
  remoteResearchStatus?: {
    summary?: string;
    readinessScore?: number;
    readinessGrade?: string;
    signalScore?: number;
    signalGrade?: string;
    readyForSimulationOnly?: boolean;
    experimentCount?: number;
  } | null;
}

const modules: Array<{ section: WorkspaceSection; label: string; icon: typeof Globe2 }> = [
  { section: 'research', label: '策略实验室', icon: FlaskConical },
  { section: 'market', label: '全球情报', icon: Globe2 },
  { section: 'committee', label: '投资委员会', icon: BrainCircuit },
  { section: 'portfolio', label: '组合管理', icon: WalletCards },
  { section: 'risk', label: '风险中心', icon: ShieldAlert },
  { section: 'execution', label: '虚拟交易台', icon: Activity },
  { section: 'etf-audit', label: 'ETF 验收', icon: ClipboardCheck },
  { section: 'cross-border', label: '跨境研究', icon: Globe2 },
];

export default function TerminalDeck({
  result,
  overview,
  intelligence,
  intelligenceLoading,
  catalog,
  request,
  loading,
  overviewLoading,
  onRequestChange,
  onRun,
  onNavigate,
  onRefreshOverview,
  selectedSymbol: controlledSymbol,
  onSelectedSymbolChange,
  onTradeSymbol,
  remoteResearchStatus = null,
}: TerminalDeckProps) {
  const [internalSymbol, setInternalSymbol] = useState<MarketSymbol | string>(request.symbol);
  const selectedSymbol = controlledSymbol ?? internalSymbol;

  useEffect(() => {
    if (controlledSymbol) return;
    setInternalSymbol(request.symbol);
  }, [controlledSymbol, request.symbol]);

  const setSelectedSymbol = (symbol: MarketSymbol) => {
    if (onSelectedSymbolChange) onSelectedSymbolChange(symbol);
    else setInternalSymbol(symbol);
  };

  const tradeSelected = (symbol: MarketSymbol) => {
    setSelectedSymbol(symbol);
    if (onTradeSymbol) onTradeSymbol(symbol);
    else onNavigate('execution');
  };

  const loadSelectedHistory = () => {
    const next = { ...request, symbol: selectedSymbol as BacktestRequest['symbol'] };
    onRequestChange(next);
    void onRun(next);
  };

  const selectedAsset = catalog?.assets.find((item) => item.symbol === selectedSymbol)
    ?? (selectedSymbol === request.symbol && result ? result.asset : null);
  const selectedTradable = selectedAsset?.assetType === 'etf';
  const lastPosition = result?.curve.at(-1)?.positionPercent ?? null;
  const signalQuality = result ? buildSignalQualityCard(result) : null;
  const localResearchStatus = buildResearchStatusSnapshot(result);
  const researchStatus = {
    ...localResearchStatus,
    readinessScore: localResearchStatus.readinessScore ?? remoteResearchStatus?.readinessScore ?? null,
    readinessGrade: localResearchStatus.readinessGrade ?? remoteResearchStatus?.readinessGrade ?? null,
    signalScore: localResearchStatus.signalScore ?? remoteResearchStatus?.signalScore ?? null,
    signalGrade: localResearchStatus.signalGrade ?? remoteResearchStatus?.signalGrade ?? null,
    readyForSimulationOnly: localResearchStatus.readyForSimulationOnly || Boolean(remoteResearchStatus?.readyForSimulationOnly),
    experimentCount: Math.max(localResearchStatus.experimentCount, remoteResearchStatus?.experimentCount ?? 0),
    summary: localResearchStatus.hasResult
      ? localResearchStatus.summary
      : (remoteResearchStatus?.summary ?? localResearchStatus.summary),
  };

  const latestFetch = overview?.snapshots
    .map((item) => item.fetchedAt)
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1) ?? overview?.generatedAt ?? null;

  return (
    <div className="terminal-deck">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="os-badge accent">COMMAND DECK</span>
          <span className="os-badge warn">公开日线 · 非盘中实时</span>
          <FreshnessBadge fetchedAt={latestFetch} label="行情源" />
          {researchStatus.readinessScore !== null && (
            <span className={`os-badge ${researchStatus.readyForSimulationOnly ? 'accent' : 'warn'}`}>
              就绪 {researchStatus.readinessScore}/{researchStatus.readinessGrade}
            </span>
          )}
          {researchStatus.signalScore !== null && (
            <span className="os-badge">信号 {researchStatus.signalScore}/{researchStatus.signalGrade}</span>
          )}
          <span className="os-badge">实验 {researchStatus.experimentCount}</span>
          {overviewLoading && <span className="os-badge">刷新中…</span>}
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="rw-secondary" onClick={() => void onRefreshOverview()} disabled={overviewLoading}>
            刷新行情
          </button>
          <button className="rw-primary" onClick={() => void onRun()} disabled={loading}>
            {loading ? '回测中…' : '刷新回测'}
          </button>
        </div>
      </div>

      <div className="td-grid">
        <WatchlistPanel
          catalog={catalog}
          overview={overview}
          selected={selectedSymbol}
          onSelect={setSelectedSymbol}
          onTrade={tradeSelected}
        />
        <DeckMainChart
          result={result}
          selectedSymbol={selectedSymbol}
          loading={loading}
          onRunSelected={loadSelectedHistory}
        />
      </div>

      <section className="td-trade-cta" aria-label="交易快捷入口">
        <div>
          <b>虚拟交易快捷通道</b>
          <p>
            当前标的 {selectedSymbol}
            {selectedTradable ? ' · ETF 可虚拟下单' : ' · 指数仅诊断，不可下单'}
            {result ? ` · 回测末仓 ${lastPosition?.toFixed(1) ?? '—'}%` : ''}
          </p>
        </div>
        <div className="td-trade-cta-actions">
          <button
            type="button"
            className="rw-primary"
            disabled={!selectedTradable}
            onClick={() => tradeSelected(selectedSymbol as MarketSymbol)}
          >
            带入下单票
          </button>
          <button type="button" className="rw-secondary" onClick={() => onNavigate('execution')}>
            打开交易台
          </button>
        </div>
      </section>

      <DeckMetricsStrip result={result} />

      <div className="td-bottom">
        <DeckIntelligenceRail feed={intelligence} loading={intelligenceLoading} />
        <DeckTradeTape result={result} />
      </div>

      {result && (
        <section className="td-panel">
          <header className="td-panel-head">
            <h3>Honesty</h3>
            <small>{result.asset.name} · {result.strategy.name}</small>
          </header>
          <div className="td-panel-body">
            <p style={{ margin: 0, color: '#aaa', fontSize: 12, lineHeight: 1.55 }}>
              {result.comparison.honestConclusion}
            </p>
          </div>
        </section>
      )}

      {result?.riskAnalytics && result.walkForward && result.marketRegime && (
        <section className="td-panel">
          <header className="td-panel-head">
            <h3>Institutional Pulse</h3>
            <small>{result.marketRegime.asOf}</small>
          </header>
          <div className="td-panel-body">
            <div className="td-metrics" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
              <div className="td-metric">
                <span>研究就绪</span>
                <strong>
                  {result.researchReadiness
                    ? `${result.researchReadiness.score}/${result.researchReadiness.grade}`
                    : signalQuality
                      ? `${signalQuality.score}/${signalQuality.grade}`
                      : '—'}
                </strong>
                <small>
                  {result.researchReadiness?.readyForSimulationOnly
                    ? '仅模拟可继续'
                    : signalQuality?.title ?? '等待回测'}
                </small>
              </div>
              <div className="td-metric">
                <span>95% VaR / 日</span>
                <strong className="negative">{result.riskAnalytics.historicalVar95Percent.toFixed(2)}%</strong>
                <small>CVaR {result.riskAnalytics.historicalCvar95Percent.toFixed(2)}%</small>
              </div>
              <div className="td-metric">
                <span>Walk-forward</span>
                <strong>{result.walkForward.passRatePercent.toFixed(0)}%</strong>
                <small>{result.walkForward.foldCount} 窗 · 最差 {result.walkForward.worstFoldCagrPercent.toFixed(1)}%</small>
              </div>
              <div className="td-metric">
                <span>市场状态</span>
                <strong style={{ fontSize: 13 }}>{result.marketRegime.title}</strong>
                <small>
                  嵌套 {result.nestedValidation ? `${result.nestedValidation.overallScore}/${result.nestedValidation.grade}` : '—'}
                </small>
              </div>
            </div>
            <p style={{ margin: '10px 0 0', color: '#888', fontSize: 11, lineHeight: 1.5 }}>
              {signalQuality?.summary ?? ''} · {result.marketRegime.detail} · {result.walkForward.summary}
            </p>
            <div style={{ marginTop: 8 }}>
              <button type="button" className="rw-text-link" onClick={() => onNavigate('risk')}>
                打开风险指挥中心
              </button>
            </div>
          </div>
        </section>
      )}

      <section className="td-panel">
        <header className="td-panel-head">
          <h3>Modules</h3>
          <small>深入研究入口</small>
        </header>
        <div className="td-panel-body">
          <div className="td-modules">
            {modules.map(({ section, label, icon: Icon }) => (
              <button key={section} type="button" onClick={() => onNavigate(section)}>
                <Icon size={14} />
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
