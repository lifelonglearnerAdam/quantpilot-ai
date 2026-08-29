import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  ClipboardCheck,
  Cloud,
  FlaskConical,
  Globe2,
  GraduationCap,
  Landmark,
  LayoutDashboard,
  LoaderCircle,
  LockKeyhole,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Users,
  WalletCards,
  WifiOff,
} from 'lucide-react';
import { toast } from 'sonner';

import {
  getDataCoverage,
  getEarningsFeed,
  getMarketIntelligence,
  getMarketOverview,
  getResearchCatalog,
  runMarketBacktest,
  type ResearchCatalog,
} from '@client/src/api/market-research';
import ExperienceBar from '@client/src/features/starter-lab/ExperienceBar';
import GuidedTour from '@client/src/features/starter-lab/GuidedTour';
import OnboardingWizard from '@client/src/features/starter-lab/OnboardingWizard';
import StarterLab from '@client/src/features/starter-lab/StarterLab';
import { runTeachingSimulation } from '@client/src/features/starter-lab/simulation';
import type {
  ExperienceMode,
  ExperienceProfile,
  OnboardingAnswers,
  SandboxSettings,
} from '@client/src/features/starter-lab/types';
import {
  defaultExperienceProfile,
  defaultSandboxSettings,
} from '@client/src/features/starter-lab/types';
import { saveExperiment } from '@client/src/features/research-workspace/experiment-registry';
import ResearchWorkspace, {
  type WorkspaceSection,
} from '@client/src/features/research-workspace/ResearchWorkspace';
import { buildResearchStatusSnapshot } from '@client/src/features/research-workspace/research-status';
import {
  buildMarkMap,
  hydratePaperAccount,
  markAccount,
  serializePaperAccount,
} from '@client/src/features/paper-trading/engine';
import { PaperSessionStrip } from '@client/src/features/paper-trading/PaperDesk';
import type { PaperAccount } from '@client/src/features/paper-trading/types';
import CommandPalette, {
  paletteSectionHotkeys,
} from '@client/src/features/terminal/CommandPalette';
import MarketTickerBar from '@client/src/features/terminal/MarketTickerBar';
import '@client/src/features/terminal/terminal.css';
import { useCloudSync } from '@client/src/hooks/use-cloud-sync';
import type {
  BacktestRequest,
  BacktestResult,
  DataCoverage,
  EarningsFeed,
  MarketIntelligenceFeed,
  MarketOverview,
  MarketSymbol,
} from '@shared/market-research.interface';
import '@client/src/features/starter-lab/starter-lab.css';
import './command-center.css';
import './terminal-theme.css';

const navigation: Array<{
  section: WorkspaceSection;
  label: string;
  icon: typeof Globe2;
}> = [
  { section: 'dashboard', label: '研究总览', icon: LayoutDashboard },
  { section: 'market', label: '全球情报', icon: Globe2 },
  { section: 'committee', label: '投资委员会', icon: BrainCircuit },
  { section: 'research', label: '策略实验室', icon: FlaskConical },
  { section: 'etf-audit', label: 'ETF轮动验收', icon: ClipboardCheck },
  { section: 'cross-border', label: '跨境ETF研究', icon: Globe2 },
  { section: 'portfolio', label: '组合管理', icon: WalletCards },
  { section: 'risk', label: '风险中心', icon: ShieldAlert },
  { section: 'execution', label: '虚拟交易台', icon: Activity },
  { section: 'learn', label: '教学练习', icon: GraduationCap },
];

const sectionSet = new Set<WorkspaceSection>(navigation.map((item) => item.section));

const statusMeta = {
  connecting: { label: '正在连接云端', icon: LoaderCircle, className: 'connecting' },
  synced: { label: '多端已同步', icon: CheckCircle2, className: 'synced' },
  offline: { label: '离线 · 修改将排队', icon: WifiOff, className: 'offline' },
  conflict: { label: '检测到版本冲突', icon: AlertTriangle, className: 'conflict' },
  error: { label: '同步异常', icon: AlertTriangle, className: 'error' },
} as const;

const today = () => new Date().toISOString().slice(0, 10);

const defaultBacktestRequest: BacktestRequest = {
  symbol: 'CSI300',
  strategy: 'sma_20_60',
  startDate: '2016-01-01',
  endDate: today(),
  initialCapital: 100_000,
  feeBps: 10,
  slippageBps: 5,
  cashYieldPercent: 2,
};

function readableError(error: unknown) {
  const payload = error as {
    response?: { data?: { error?: { message?: string; details?: string } } };
    message?: string;
  };
  return payload.response?.data?.error?.message ?? payload.message ?? '未知错误';
}
export default function CommandCenter() {
  const navigate = useNavigate();
  const params = useParams<{ section?: string }>();
  const section = sectionSet.has((params.section ?? 'dashboard') as WorkspaceSection)
    ? (params.section ?? 'dashboard') as WorkspaceSection
    : 'dashboard';
  const cloud = useCloudSync();
  const experiencePayload = cloud.documents['app-preferences:experience-profile']?.payload as Partial<ExperienceProfile> | undefined;
  const sandboxPayload = cloud.documents['risk-limits:safety-sandbox']?.payload as Partial<SandboxSettings> | undefined;
  const researchPayload = cloud.documents['strategy-config:latest-backtest']?.payload as {
    request?: Partial<BacktestRequest>;
  } | undefined;
  const paperPayload = cloud.documents['portfolio:paper-account']?.payload as Partial<PaperAccount> | undefined;
  const researchStatusPayload = cloud.documents['dashboard:research-status']?.payload as {
    summary?: string;
    readinessScore?: number;
    readinessGrade?: string;
    signalScore?: number;
    signalGrade?: string;
    readyForSimulationOnly?: boolean;
    experimentCount?: number;
  } | undefined;

  const [experienceProfile, setExperienceProfile] = useState<ExperienceProfile>(defaultExperienceProfile);
  const [sandbox, setSandbox] = useState<SandboxSettings>(defaultSandboxSettings);
  const [paperAccount, setPaperAccount] = useState<PaperAccount>(() => hydratePaperAccount(undefined, defaultSandboxSettings.virtualCapital));
  const [paperHydrated, setPaperHydrated] = useState(false);
  const [remoteResearchStatus, setRemoteResearchStatus] = useState<typeof researchStatusPayload>(undefined);
  const [profileSaving, setProfileSaving] = useState(false);
  const [sandboxSaving, setSandboxSaving] = useState(false);
  const [paperSaving, setPaperSaving] = useState(false);
  const [showWizard, setShowWizard] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [onboardingPrompted, setOnboardingPrompted] = useState(false);
  const [request, setRequest] = useState<BacktestRequest>(defaultBacktestRequest);
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [overview, setOverview] = useState<MarketOverview | null>(null);
  const [dataCoverage, setDataCoverage] = useState<DataCoverage | null>(null);
  const [intelligence, setIntelligence] = useState<MarketIntelligenceFeed | null>(null);
  const [earnings, setEarnings] = useState<EarningsFeed | null>(null);
  const [catalog, setCatalog] = useState<ResearchCatalog | null>(null);
  const [loading, setLoading] = useState(false);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [intelligenceLoading, setIntelligenceLoading] = useState(false);
  const [earningsLoading, setEarningsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [configHydrated, setConfigHydrated] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [selectedSymbol, setSelectedSymbol] = useState<MarketSymbol | string>(defaultBacktestRequest.symbol);
  const initialRunStarted = useRef(false);

  useEffect(() => {
    if (!experiencePayload) return;
    setExperienceProfile((current) => ({
      ...current,
      ...experiencePayload,
      answers: { ...current.answers, ...experiencePayload.answers },
    }));
  }, [experiencePayload]);

  useEffect(() => {
    if (!sandboxPayload) return;
    setSandbox((current) => ({
      ...current,
      ...sandboxPayload,
      virtualOnly: true,
      realTradingEnabled: false,
    }));
  }, [sandboxPayload]);

  useEffect(() => {
    if (!cloud.session || paperHydrated) return;
    setPaperAccount(hydratePaperAccount(paperPayload, sandbox.virtualCapital));
    setPaperHydrated(true);
  }, [cloud.session, paperHydrated, paperPayload, sandbox.virtualCapital]);

  useEffect(() => {
    if (!researchStatusPayload) return;
    setRemoteResearchStatus(researchStatusPayload);
  }, [researchStatusPayload]);

  useEffect(() => {
    if (!cloud.session || configHydrated) return;
    if (researchPayload?.request) {
      setRequest({
        ...defaultBacktestRequest,
        ...researchPayload.request,
        endDate: researchPayload.request.endDate ?? today(),
      });
    }
    setConfigHydrated(true);
  }, [cloud.session, configHydrated, researchPayload]);

  useEffect(() => {
    if (!cloud.session || onboardingPrompted) return;
    setOnboardingPrompted(true);
    if (!experiencePayload?.onboardingCompleted) setShowWizard(true);
  }, [cloud.session, experiencePayload?.onboardingCompleted, onboardingPrompted]);

  const refreshOverview = useCallback(async (forceRefresh = false) => {
    setOverviewLoading(true);
    try {
      const [overviewResult, coverageResult] = await Promise.allSettled([
        getMarketOverview(forceRefresh),
        getDataCoverage(),
      ]);
      if (overviewResult.status === 'rejected') throw overviewResult.reason;
      setOverview(overviewResult.value);
      if (coverageResult.status === 'fulfilled') setDataCoverage(coverageResult.value);
      else toast.warning('专业数据接入状态暂时不可用，公开日线行情不受影响');
    } catch (overviewError) {
      toast.error(`行情概览读取失败：${readableError(overviewError)}`);
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  const refreshIntelligence = useCallback(async (forceRefresh = false) => {
    setIntelligenceLoading(true);
    try {
      setIntelligence(await getMarketIntelligence(forceRefresh));
    } catch (intelligenceError) {
      if (forceRefresh) toast.error(`全球情报刷新失败：${readableError(intelligenceError)}`);
    } finally {
      setIntelligenceLoading(false);
    }
  }, []);

  const refreshEarnings = useCallback(async (symbol: BacktestRequest['symbol'], forceRefresh = false) => {
    setEarningsLoading(true);
    try {
      setEarnings(await getEarningsFeed(symbol, forceRefresh));
    } catch (earningsError) {
      if (forceRefresh) toast.error(`财报同步失败：${readableError(earningsError)}`);
    } finally {
      setEarningsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshOverview();
    getResearchCatalog().then(setCatalog).catch(() => {
      toast.warning('标的目录暂时不可用，已使用内置白名单');
    });
    const timer = window.setInterval(() => void refreshOverview(), 10 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [refreshOverview]);

  useEffect(() => {
    void refreshIntelligence();
    const timer = window.setInterval(() => void refreshIntelligence(), 60 * 1000);
    return () => window.clearInterval(timer);
  }, [refreshIntelligence]);

  useEffect(() => {
    setEarnings(null);
    void refreshEarnings(request.symbol);
    const timer = window.setInterval(() => void refreshEarnings(request.symbol), 10 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [refreshEarnings, request.symbol]);

  const runResearch = useCallback(async (override?: BacktestRequest) => {
    const nextRequest = override ?? request;
    if (!nextRequest.startDate || !nextRequest.endDate || nextRequest.startDate >= nextRequest.endDate) {
      toast.error('开始日期必须早于结束日期');
      return;
    }
    setRequest(nextRequest);
    setLoading(true);
    setError(null);
    try {
      const nextResult = await runMarketBacktest(nextRequest);
      setResult(nextResult);
      try {
        saveExperiment(nextResult);
      } catch {
        // local registry must never block research
      }
      try {
        const status = buildResearchStatusSnapshot(nextResult);
        await cloud.saveDocument('dashboard', 'research-status', {
          visibility: 'private',
          ...status,
        }, Object.keys(status));
      } catch {
        // status sync is best-effort
      }
      try {
        await cloud.saveDocument('strategy-config', 'latest-backtest', {
          visibility: 'private',
          request: nextRequest,
          latestRun: {
            runId: nextResult.runId,
            generatedAt: nextResult.generatedAt,
            actualEndDate: nextResult.data.actualEndDate,
            strategyName: nextResult.strategy.name,
            assetName: nextResult.asset.name,
            outOfSampleCagrPercent: nextResult.metrics.outOfSample.cagrPercent,
            outOfSampleMaxDrawdownPercent: nextResult.metrics.outOfSample.maxDrawdownPercent,
            verdict: nextResult.verdict,
          },
        }, ['request', 'latestRun', 'visibility']);
      } catch {
        toast.warning('回测已完成，但研究配置同步失败；结果没有公开');
      }
      const goldGap = nextResult.comparison.versusGoldOosCagrPercent;
      toast.success(goldGap >= 0
        ? `真实回测完成：样本外年化比黄金高 ${goldGap.toFixed(2)} 个百分点`
        : `真实回测完成：样本外年化落后黄金 ${Math.abs(goldGap).toFixed(2)} 个百分点`);
    } catch (runError) {
      const message = readableError(runError);
      setError(message);
      toast.error(`回测失败：${message}`);
    } finally {
      setLoading(false);
    }
  }, [cloud, request]);

  useEffect(() => {
    if (!configHydrated || initialRunStarted.current) return;
    initialRunStarted.current = true;
    void runResearch(request);
  }, [configHydrated, request, runResearch]);

  useEffect(() => {
    setSelectedSymbol(request.symbol);
  }, [request.symbol]);

  const openSection = useCallback((target: WorkspaceSection) => {
    navigate(target === 'dashboard' ? '/' : `/${target}`);
  }, [navigate]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen(true);
        return;
      }
      if (!typing && event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        setPaletteOpen(true);
        return;
      }
      if (typing || event.ctrlKey || event.metaKey || event.altKey) return;
      const nextSection = paletteSectionHotkeys[event.key];
      if (nextSection) {
        event.preventDefault();
        openSection(nextSection);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openSection]);

  const saveExperienceProfile = async (next: ExperienceProfile, changedFields: string[]) => {
    setExperienceProfile(next);
    setProfileSaving(true);
    try {
      await cloud.saveDocument('app-preferences', 'experience-profile', { ...next }, changedFields);
    } finally {
      setProfileSaving(false);
    }
  };

  const changeMode = async (mode: ExperienceMode) => {
    if (mode === experienceProfile.mode || profileSaving) return;
    const next = { ...experienceProfile, mode, updatedAt: new Date().toISOString() };
    try {
      await saveExperienceProfile(next, ['mode', 'updatedAt']);
      toast.success(`已切换到${mode === 'beginner' ? '新手' : mode === 'advanced' ? '进阶' : '专业'}模式，并同步到其他设备`);
    } catch {
      toast.error('模式保存失败，已载入云端最新设置');
    }
  };

  const completeOnboarding = async (answers: OnboardingAnswers) => {
    const now = new Date().toISOString();
    const nextProfile: ExperienceProfile = {
      ...experienceProfile,
      onboardingCompleted: true,
      answers,
      lastSimulationAt: now,
      updatedAt: now,
    };
    const nextSandbox: SandboxSettings = {
      ...sandbox,
      virtualOnly: true,
      virtualCapital: answers.virtualCapital,
      realTradingEnabled: false,
      updatedAt: now,
    };
    setExperienceProfile(nextProfile);
    setSandbox(nextSandbox);
    setProfileSaving(true);
    setSandboxSaving(true);
    try {
      await Promise.all([
        cloud.saveDocument('app-preferences', 'experience-profile', { ...nextProfile }, ['onboardingCompleted', 'answers', 'lastSimulationAt', 'updatedAt']),
        cloud.saveDocument('risk-limits', 'safety-sandbox', { ...nextSandbox }, ['virtualCapital', 'virtualOnly', 'realTradingEnabled', 'updatedAt']),
      ]);
      const nextRequest = { ...request, initialCapital: answers.virtualCapital };
      setRequest(nextRequest);
      setShowWizard(false);
      navigate('/research');
      await runResearch(nextRequest);
      toast.success('目标已保存，并完成第一轮真实历史回测');
    } catch {
      toast.error('目标保存或真实回测失败，请检查网络后重试');
    } finally {
      setProfileSaving(false);
      setSandboxSaving(false);
    }
  };

  const rerunTeachingSimulation = async () => {
    const now = new Date().toISOString();
    const next = { ...experienceProfile, lastSimulationAt: now, updatedAt: now };
    try {
      await saveExperienceProfile(next, ['lastSimulationAt', 'updatedAt']);
      toast.success('教学练习已重置；它仍是合成界面练习，不计入正式研究');
    } catch {
      toast.error('教学练习记录保存失败');
    }
  };

  const saveSandbox = async (next: SandboxSettings) => {
    setSandbox(next);
    setSandboxSaving(true);
    try {
      await cloud.saveDocument('risk-limits', 'safety-sandbox', { ...next }, ['maxSingleTradePct', 'maxDailyLossPct', 'emergencyPaused', 'updatedAt']);
      toast.success(next.emergencyPaused ? '虚拟下单已暂停' : '安全沙盒设置已同步');
    } catch {
      toast.error('安全设置保存失败，已载入云端最新版本');
    } finally {
      setSandboxSaving(false);
    }
  };

  const savePaperAccount = async (next: PaperAccount) => {
    setPaperAccount(next);
    setPaperSaving(true);
    try {
      await cloud.saveDocument(
        'portfolio',
        'paper-account',
        serializePaperAccount(next),
        ['cash', 'positions', 'orders', 'realizedPnl', 'dayStartEquity', 'dayStartDate', 'updatedAt', 'virtualOnly'],
      );
    } finally {
      setPaperSaving(false);
    }
  };

  const teachingResult = useMemo(() => experienceProfile.onboardingCompleted
    ? runTeachingSimulation(experienceProfile.answers)
    : null, [experienceProfile.answers, experienceProfile.onboardingCompleted, experienceProfile.lastSimulationAt]);
  const paperSnapshot = useMemo(
    () => markAccount(paperAccount, buildMarkMap(overview)),
    [overview, paperAccount],
  );
  const status = statusMeta[cloud.status];
  const StatusIcon = status.icon;
  const maskedUser = cloud.session?.userId
    ? `${cloud.session.userId.slice(0, 7)}…${cloud.session.userId.slice(-4)}`
    : '认证中';
  const pageTitle = navigation.find((item) => item.section === section)?.label ?? '研究总览';

  const handleTickerSelect = (symbol: MarketSymbol) => {
    setSelectedSymbol(symbol);
    if (section !== 'dashboard' && section !== 'execution') openSection('dashboard');
  };

  const handleTradeSymbol = (symbol: MarketSymbol) => {
    setSelectedSymbol(symbol);
    openSection('execution');
  };

  return (
    <div className="os-shell">
      <div className="os-ticker-slot">
        <MarketTickerBar
          overview={overview}
          activeSymbol={selectedSymbol}
          onSelectSymbol={handleTickerSelect}
        />
      </div>

      <aside className="os-sidebar">
        <button className="os-brand" onClick={() => openSection('dashboard')}>
          <span className="os-logo"><Landmark size={18} /></span>
          <div><strong>QuantPilot OS</strong><small>Terminal · 公开日线</small></div>
        </button>
        <nav aria-label="主要功能">
          {navigation.map(({ section: target, label, icon: Icon }) => (
            <button key={target} className={section === target ? 'active' : ''} onClick={() => openSection(target)}>
              <Icon size={16} /><span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="os-sidebar-foot">
          <div className="os-account"><Users size={15} /><div><span>当前账户</span><b>{maskedUser}</b></div></div>
          <p><LockKeyhole size={12} />仅虚拟 · 禁止实盘</p>
          <small>公开日线研究台 · 非盘中实时</small>
        </div>
      </aside>

      <main className="os-main">
        <header className="os-topbar">
          <div>
            <span className="os-kicker">QUANT TERMINAL · NOT INVESTMENT ADVICE</span>
            <h1>{pageTitle}</h1>
            <div className="os-session-badges">
              <span className="os-badge warn">公开日线 · 非实时</span>
              <span className="os-badge accent">真实交易关闭</span>
              <span className="os-badge">Ctrl+K 命令面板</span>
            </div>
          </div>
          <div className="os-sync-meta">
            <button className="os-cmd-btn" onClick={() => setPaletteOpen(true)} aria-label="打开命令面板">
              <Terminal size={14} />
              <span>命令</span>
              <kbd>⌘K</kbd>
            </button>
            <button className="os-refresh" onClick={() => void refreshOverview(true)} aria-label="刷新行情"><RefreshCw size={15} /></button>
            <button className="os-refresh" onClick={cloud.refresh} aria-label="立即同步"><Cloud size={15} /></button>
            <div className={`os-sync-pill ${status.className}`}><StatusIcon size={14} className={cloud.status === 'connecting' ? 'spin' : ''} /><span>{status.label}</span></div>
          </div>
        </header>

        {section !== 'dashboard' && (
          <ExperienceBar
            mode={experienceProfile.mode}
            saving={profileSaving}
            onModeChange={changeMode}
            onOpenWizard={() => setShowWizard(true)}
            onStartGuide={() => {
              if (section !== 'research') openSection('research');
              window.setTimeout(() => setGuideOpen(true), 120);
            }}
          />
        )}

        <ResearchWorkspace
          section={section}
          mode={experienceProfile.mode}
          result={result}
          overview={overview}
          dataCoverage={dataCoverage}
          intelligence={intelligence}
          intelligenceLoading={intelligenceLoading}
          earnings={earnings}
          earningsLoading={earningsLoading}
          catalog={catalog}
          request={request}
          loading={loading}
          overviewLoading={overviewLoading}
          error={error}
          onRequestChange={setRequest}
          onRun={runResearch}
          onRefreshOverview={() => refreshOverview(true)}
          onRefreshIntelligence={refreshIntelligence}
          onRefreshEarnings={refreshEarnings}
          onNavigate={openSection}
          sandbox={sandbox}
          sandboxSaving={sandboxSaving}
          onSandboxChange={saveSandbox}
          selectedSymbol={selectedSymbol}
          onSelectedSymbolChange={setSelectedSymbol}
          onTradeSymbol={handleTradeSymbol}
          paperAccount={paperAccount}
          paperSaving={paperSaving}
          onPaperAccountChange={savePaperAccount}
          learningContent={(
            <StarterLab
              mode={experienceProfile.mode}
              result={teachingResult}
              sandbox={sandbox}
              sandboxSaving={sandboxSaving}
              onOpenWizard={() => setShowWizard(true)}
              onRunAgain={rerunTeachingSimulation}
              onSandboxChange={saveSandbox}
            />
          )}
        />

        <PaperSessionStrip
          snapshot={paperSnapshot}
          emergencyPaused={sandbox.emergencyPaused}
          onOpenExecution={() => openSection('execution')}
        />

        <CommandPalette
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
          onNavigate={openSection}
          onRefreshOverview={() => void refreshOverview(true)}
          onRefreshIntelligence={() => void refreshIntelligence(true)}
          onRunBacktest={() => void runResearch()}
        />

        <OnboardingWizard
          open={showWizard}
          initialAnswers={experienceProfile.answers}
          saving={profileSaving || sandboxSaving || loading}
          onClose={() => setShowWizard(false)}
          onComplete={completeOnboarding}
        />
        <GuidedTour
          open={guideOpen}
          onClose={() => setGuideOpen(false)}
          onChooseDemo={() => {
            setGuideOpen(false);
            setRequest(defaultBacktestRequest);
            openSection('research');
          }}
        />

        <footer className="os-footer"><ShieldCheck size={13} />公开日线 · 非盘中实时 · 可复现回测 · 真实交易关闭 · 跨端同步</footer>
      </main>
    </div>
  );
}
