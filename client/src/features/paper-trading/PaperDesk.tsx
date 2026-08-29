import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  FlaskConical,
  LockKeyhole,
  PauseCircle,
  PlayCircle,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';

import type { ResearchCatalog } from '@client/src/api/market-research';
import { getMarketHistory } from '@client/src/api/market-research';
import {
  applyBacktestTargetDraft,
  applyMultiLegTargetDraft,
  buildMarkMap,
  cancelAllWorkingOrders,
  cancelWorkingOrder,
  markAccount,
  placePaperOrder,
  processWorkingOrders,
  resetPaperAccount,
  serializePaperAccount,
} from '@client/src/features/paper-trading/engine';
import {
  loadPaperDailyJournal,
  upsertPaperDailyJournal,
  type PaperDailyJournalEntry,
} from '@client/src/features/paper-trading/daily-journal';
import {
  analyzeCovarianceRisk,
  buildCovarianceInputsFromSnapshot,
} from '@client/src/features/paper-trading/covariance-risk';
import {
  appendPaperEquitySnapshot,
  clearPaperEquityHistory,
  loadPaperEquityHistory,
  type PaperEquityPoint,
} from '@client/src/features/paper-trading/equity-history';
import {
  optimizePaperAllocation,
  type OptimizerMethod,
} from '@client/src/features/paper-trading/optimizer';
import {
  analyzePaperBookRisk,
  buildAllocationTemplate,
  type AllocationTemplateId,
} from '@client/src/features/paper-trading/portfolio-risk';
import { analyzeRiskBudget } from '@client/src/features/paper-trading/risk-budget';
import { analyzePaperTca } from '@client/src/features/paper-trading/tca';
import type {
  PaperAccount,
  PaperFillMode,
  PaperQtyMode,
  PaperSide,
  PlaceOrderInput,
} from '@client/src/features/paper-trading/types';
import type { SandboxSettings } from '@client/src/features/starter-lab/types';
import { suggestKellySize } from '@client/src/features/research-workspace/sizing-capacity';
import type { BacktestResult, MarketOverview, MarketSymbol } from '@shared/market-research.interface';
import './paper-desk.css';

const fallbackAssets: ResearchCatalog['assets'] = [
  { symbol: 'CSI300', name: '沪深300 ETF（510300）', market: '上海', assetType: 'etf', currency: 'CNY', description: '' },
  { symbol: 'GOLD_ETF', name: '黄金 ETF（518880）', market: '上海', assetType: 'etf', currency: 'CNY', description: '' },
  { symbol: 'CSI500', name: '中证500 ETF（510500）', market: '上海', assetType: 'etf', currency: 'CNY', description: '' },
  { symbol: 'SSE50', name: '上证50 ETF（510050）', market: '上海', assetType: 'etf', currency: 'CNY', description: '' },
  { symbol: 'SP500_QDII', name: '标普500 QDII（513650）', market: '上海', assetType: 'etf', currency: 'CNY', description: '' },
  { symbol: 'NASDAQ100_QDII', name: '纳指100 QDII（513100）', market: '上海', assetType: 'etf', currency: 'CNY', description: '' },
  { symbol: 'HSTECH_QDII', name: '恒生科技 ETF（513180）', market: '上海', assetType: 'etf', currency: 'CNY', description: '' },
  { symbol: 'DOW30_QDII', name: '道琼斯 ETF（513400）', market: '上海', assetType: 'etf', currency: 'CNY', description: '' },
];

interface PaperDeskProps {
  account: PaperAccount;
  sandbox: SandboxSettings;
  overview: MarketOverview | null;
  catalog: ResearchCatalog | null;
  selectedSymbol?: MarketSymbol | string;
  result?: BacktestResult | null;
  saving?: boolean;
  onAccountChange: (next: PaperAccount) => Promise<void>;
  onSandboxChange: (next: SandboxSettings) => Promise<void>;
}

function money(value: number) {
  return `¥${value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function signed(value: number) {
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
}

function tone(value: number) {
  return value > 0 ? 'positive' : value < 0 ? 'negative' : 'neutral';
}

export default function PaperDesk({
  account,
  sandbox,
  overview,
  catalog,
  selectedSymbol,
  result = null,
  saving = false,
  onAccountChange,
  onSandboxChange,
}: PaperDeskProps) {
  const assets = catalog?.assets?.filter((item) => item.assetType === 'etf') ?? fallbackAssets;
  const tradableSymbols = useMemo(() => new Set(assets.map((item) => item.symbol)), [assets]);
  const marks = useMemo(() => buildMarkMap(overview), [overview]);
  const snapshot = useMemo(() => markAccount(account, marks), [account, marks]);
  const bookRisk = useMemo(() => analyzePaperBookRisk(snapshot), [snapshot]);
  const allocationTemplates = useMemo(() => {
    const ids: AllocationTemplateId[] = ['balanced_503020', 'risk_off_defensive', 'equal_risk_sleeves', 'keep_cash_heavy'];
    return ids
      .map((id) => buildAllocationTemplate(id, marks, snapshot))
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
  }, [marks, snapshot]);
  const kelly = useMemo(() => {
    if (!result) return null;
    return suggestKellySize({
      outOfSampleCagrPercent: result.metrics.outOfSample.cagrPercent,
      outOfSampleVolatilityPercent: result.metrics.outOfSample.volatilityPercent,
      cashYieldPercent: result.request.cashYieldPercent,
      maxSingleTradePct: sandbox.maxSingleTradePct,
    });
  }, [result, sandbox.maxSingleTradePct]);
  const tca = useMemo(() => analyzePaperTca(account), [account]);
  const riskBudget = useMemo(() => analyzeRiskBudget(snapshot, {
    maxSingleNamePercent: Math.max(sandbox.maxSingleTradePct * 2, 30),
    maxGrossExposurePercent: 100 - Math.min(sandbox.maxDailyLossPct, 10),
    minCashPercent: 5,
    maxDayLossPercent: sandbox.maxDailyLossPct,
  }), [sandbox.maxDailyLossPct, sandbox.maxSingleTradePct, snapshot]);
  const [optimizerLoading, setOptimizerLoading] = useState(false);
  const [equityHistory, setEquityHistory] = useState<PaperEquityPoint[]>(() => loadPaperEquityHistory());
  const [dailyJournal, setDailyJournal] = useState<PaperDailyJournalEntry[]>(() => loadPaperDailyJournal());
  const [historyBySymbol, setHistoryBySymbol] = useState<Map<MarketSymbol, number[]>>(new Map());
  const [covLoading, setCovLoading] = useState(false);

  useEffect(() => {
    setEquityHistory(appendPaperEquitySnapshot(snapshot));
    setDailyJournal(upsertPaperDailyJournal({
      snapshot,
      account,
      tca,
      budget: riskBudget,
    }));
  }, [account, riskBudget, snapshot, tca]);

  useEffect(() => {
    const symbols = snapshot.positions.map((position) => position.symbol);
    if (!symbols.length) {
      setHistoryBySymbol(new Map());
      return;
    }
    let cancelled = false;
    setCovLoading(true);
    const endDate = new Date().toISOString().slice(0, 10);
    const startDate = new Date(Date.now() - 400 * 86_400_000).toISOString().slice(0, 10);
    Promise.allSettled(symbols.map(async (symbol) => {
      const history = await getMarketHistory(symbol, startDate, endDate);
      return [symbol, history.bars.map((bar) => bar.close)] as const;
    })).then((results) => {
      if (cancelled) return;
      const next = new Map<MarketSymbol, number[]>();
      results.forEach((result) => {
        if (result.status === 'fulfilled') next.set(result.value[0], result.value[1]);
      });
      setHistoryBySymbol(next);
      setCovLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [snapshot.positions.map((position) => position.symbol).join('|')]);

  const covarianceRisk = useMemo(() => {
    const inputs = buildCovarianceInputsFromSnapshot(snapshot, historyBySymbol, marks);
    return analyzeCovarianceRisk(inputs);
  }, [historyBySymbol, marks, snapshot]);

  const [symbol, setSymbol] = useState<MarketSymbol>((selectedSymbol as MarketSymbol) || assets[0]?.symbol || 'CSI300');
  const [side, setSide] = useState<PaperSide>('buy');
  const [qtyMode, setQtyMode] = useState<PaperQtyMode>('percent');
  const [fillMode, setFillMode] = useState<PaperFillMode>('last_close');
  const [shares, setShares] = useState('100');
  const [notional, setNotional] = useState('10000');
  const [percent, setPercent] = useState(String(Math.min(sandbox.maxSingleTradePct, 10)));
  const [limitPrice, setLimitPrice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [ticketFlash, setTicketFlash] = useState(false);

  useEffect(() => {
    if (!selectedSymbol || !tradableSymbols.has(selectedSymbol as MarketSymbol)) return;
    setSymbol(selectedSymbol as MarketSymbol);
    setTicketFlash(true);
    const timer = window.setTimeout(() => setTicketFlash(false), 900);
    return () => window.clearTimeout(timer);
  }, [selectedSymbol, tradableSymbols]);

  const asset = assets.find((item) => item.symbol === symbol) ?? assets[0];
  const mark = marks.get(symbol);
  const lastBacktestPosition = result?.curve.at(-1)?.positionPercent ?? null;
  const rotationLegs = result?.rotationAnalysis?.latestRanking
    ?.filter((item) => item.selected)
    .map((item) => {
      const mark = marks.get(item.code as MarketSymbol);
      if (!mark) return null;
      return {
        symbol: item.code as MarketSymbol,
        name: item.name,
        targetPercent: 50,
        mark,
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item)) ?? [];
  const canImportRotation = Boolean(
    result?.strategy.id === 'industry_top2_6m_sma120'
    && result.rotationAnalysis?.latestRiskOn
    && rotationLegs.length >= 1,
  );
  const canImportBacktest = canImportRotation || Boolean(
    result
    && result.asset.assetType === 'etf'
    && tradableSymbols.has(result.asset.symbol)
    && lastBacktestPosition !== null
    && lastBacktestPosition > 0
    && marks.get(result.asset.symbol),
  );

  const preview = useMemo(() => {
    if (!mark) return null;
    let qty = 0;
    if (qtyMode === 'shares') qty = Number(shares) || 0;
    else if (qtyMode === 'notional') qty = (Number(notional) || 0) / mark.price;
    else qty = (snapshot.equity * ((Number(percent) || 0) / 100)) / mark.price;
    qty = Math.floor(qty * 1000) / 1000;
    const gross = qty * mark.price;
    const fee = gross * (account.feeBps / 10_000);
    return { qty, gross, fee, total: side === 'buy' ? gross + fee : Math.max(0, gross - fee) };
  }, [account.feeBps, mark, notional, percent, qtyMode, shares, side, snapshot.equity]);

  const submit = async () => {
    if (!asset || !mark) {
      toast.error('当前标的没有可用公开日线价格');
      return;
    }
    setSubmitting(true);
    try {
      const input: PlaceOrderInput = {
        symbol,
        name: asset.name,
        side,
        qtyMode,
        fillMode,
        shares: qtyMode === 'shares' ? Number(shares) : undefined,
        notional: qtyMode === 'notional' ? Number(notional) : undefined,
        percent: qtyMode === 'percent' ? Number(percent) : undefined,
        limitPrice: fillMode === 'limit' ? Number(limitPrice) : undefined,
        mark,
        maxSingleTradePct: sandbox.maxSingleTradePct,
        maxDailyLossPct: sandbox.maxDailyLossPct,
        emergencyPaused: sandbox.emergencyPaused,
        nextSessionLabel: '下一交易日开盘代理',
      };
      const result = placePaperOrder(snapshot.account, input);
      await onAccountChange(result.account);
      if (result.ok) toast.success(result.message);
      else toast.error(result.message);
    } catch {
      toast.error('虚拟订单同步失败');
    } finally {
      setSubmitting(false);
    }
  };

  const resetBook = async () => {
    if (!window.confirm('确认重置虚拟账户？持仓与订单记录将被清空。')) return;
    try {
      await onAccountChange(resetPaperAccount(sandbox.virtualCapital, account.feeBps));
      toast.success('虚拟账户已重置');
    } catch {
      toast.error('重置失败');
    }
  };

  const importBacktestDraft = async () => {
    if (!result) {
      toast.error('没有可导入的回测结果');
      return;
    }

    if (canImportRotation) {
      const confirmed = window.confirm(
        [
          '将用行业轮动最新持仓覆盖当前虚拟账户（先清空再等权买入）。',
          `策略：${result.strategy.name}`,
          `持仓腿：${rotationLegs.map((leg) => `${leg.symbol} ${leg.targetPercent}%`).join(' · ')}`,
          '参考价来自公开日线收盘，不会发送真实订单。是否继续？',
        ].join('\n'),
      );
      if (!confirmed) return;
      setSubmitting(true);
      try {
        const draft = applyMultiLegTargetDraft({
          virtualCapital: sandbox.virtualCapital,
          feeBps: account.feeBps,
          legs: rotationLegs,
          emergencyPaused: sandbox.emergencyPaused,
          sourceLabel: `轮动导入 · ${result.strategy.name}`,
        });
        await onAccountChange(draft.account);
        if (draft.ok) {
          setSymbol(rotationLegs[0].symbol);
          toast.success(draft.message);
        } else {
          toast.error(draft.message);
        }
      } catch {
        toast.error('轮动持仓导入失败');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (lastBacktestPosition === null) {
      toast.error('没有可导入的回测结果');
      return;
    }
    const importMark = marks.get(result.asset.symbol);
    if (!importMark) {
      toast.error('该回测标的暂无公开日线报价');
      return;
    }
    const confirmed = window.confirm(
      [
        '将用回测末仓覆盖当前虚拟账户（先清空再按目标比例买入）。',
        `标的：${result.asset.symbol} · ${result.asset.name}`,
        `策略：${result.strategy.name}`,
        `末仓：${lastBacktestPosition.toFixed(1)}%`,
        `参考价：${importMark.price.toFixed(3)}（${importMark.date ?? '无日期'} · 日线）`,
        '不会发送真实订单。是否继续？',
      ].join('\n'),
    );
    if (!confirmed) return;

    setSubmitting(true);
    try {
      const draft = applyBacktestTargetDraft({
        virtualCapital: sandbox.virtualCapital,
        feeBps: account.feeBps,
        symbol: result.asset.symbol,
        name: result.asset.name,
        targetPercent: lastBacktestPosition,
        mark: importMark,
        emergencyPaused: sandbox.emergencyPaused,
        sourceLabel: `回测导入 · ${result.strategy.name}`,
      });
      await onAccountChange(draft.account);
      if (draft.ok) {
        setSymbol(result.asset.symbol);
        toast.success(draft.message);
      } else {
        toast.error(draft.message);
      }
    } catch {
      toast.error('回测仓位导入失败');
    } finally {
      setSubmitting(false);
    }
  };

  const togglePause = async () => {
    try {
      await onSandboxChange({
        ...sandbox,
        virtualOnly: true,
        realTradingEnabled: false,
        emergencyPaused: !sandbox.emergencyPaused,
        updatedAt: new Date().toISOString(),
      });
      toast.success(sandbox.emergencyPaused ? '虚拟下单已恢复' : '紧急暂停：虚拟下单已冻结');
    } catch {
      toast.error('安全开关保存失败');
    }
  };

  const applyAllocation = async (templateId: AllocationTemplateId) => {
    const template = buildAllocationTemplate(templateId, marks, snapshot);
    if (!template) {
      toast.error('该配置模板缺少公开日线报价');
      return;
    }
    const confirmed = window.confirm(
      [
        `将用“${template.title}”覆盖当前虚拟账户。`,
        template.detail,
        `持仓腿：${template.legs.map((leg) => `${leg.symbol} ${leg.targetPercent}%`).join(' · ')}`,
        '先清空再按目标权重买入，不会发送真实订单。是否继续？',
      ].join('\n'),
    );
    if (!confirmed) return;
    setSubmitting(true);
    try {
      const draft = applyMultiLegTargetDraft({
        virtualCapital: sandbox.virtualCapital,
        feeBps: account.feeBps,
        legs: template.legs,
        emergencyPaused: sandbox.emergencyPaused,
        sourceLabel: `配置模板 · ${template.title}`,
      });
      await onAccountChange(draft.account);
      if (draft.ok) {
        if (template.legs[0]) setSymbol(template.legs[0].symbol);
        toast.success(draft.message);
      } else {
        toast.error(draft.message);
      }
    } catch {
      toast.error('配置模板应用失败');
    } finally {
      setSubmitting(false);
    }
  };

  const flushWorkingOrders = async () => {
    setSubmitting(true);
    try {
      const averageDailyAmountBySymbol = new Map<MarketSymbol, number>();
      historyBySymbol.forEach((closes, symbol) => {
        if (closes.length < 2) return;
        // crude ADV proxy: mean(close) * assumed unit volume scale is unavailable; skip unless we have mark.
        const mark = marks.get(symbol);
        if (!mark) return;
        // without volume series here, use equity fraction placeholder only when closes exist
        averageDailyAmountBySymbol.set(symbol, mark.price * 1_000_000);
      });
      const result = processWorkingOrders(account, marks, {
        maxSingleTradePct: sandbox.maxSingleTradePct,
        maxDailyLossPct: sandbox.maxDailyLossPct,
        emergencyPaused: sandbox.emergencyPaused,
        averageDailyAmountBySymbol,
      });
      await onAccountChange(result.account);
      if (result.filled + result.rejected === 0) toast.message('没有待成交挂单');
      else toast.success(`挂单处理完成：成交 ${result.filled} · 拒绝 ${result.rejected}`);
    } catch {
      toast.error('处理挂单失败');
    } finally {
      setSubmitting(false);
    }
  };

  const cancelOneWorking = async (orderId: string) => {
    setSubmitting(true);
    try {
      await onAccountChange(cancelWorkingOrder(account, orderId));
      toast.success('已取消挂单');
    } catch {
      toast.error('取消挂单失败');
    } finally {
      setSubmitting(false);
    }
  };

  const cancelAllWorking = async () => {
    setSubmitting(true);
    try {
      const result = cancelAllWorkingOrders(account);
      await onAccountChange(result.account);
      toast.success(result.cancelled ? `已取消 ${result.cancelled} 笔挂单` : '没有可取消挂单');
    } catch {
      toast.error('批量取消失败');
    } finally {
      setSubmitting(false);
    }
  };

  const runOptimizer = async (method: OptimizerMethod) => {
    const universe = (catalog?.assets ?? fallbackAssets)
      .filter((item) => item.assetType === 'etf')
      .slice(0, 6);
    if (universe.length < 2) {
      toast.error('可优化 ETF 不足');
      return;
    }
    setOptimizerLoading(true);
    try {
      const endDate = new Date().toISOString().slice(0, 10);
      const startDate = new Date(Date.now() - 400 * 86_400_000).toISOString().slice(0, 10);
      const histories = await Promise.allSettled(
        universe.map(async (asset) => {
          const history = await getMarketHistory(asset.symbol, startDate, endDate);
          const mark = marks.get(asset.symbol);
          if (!mark) throw new Error(`${asset.symbol} 无报价`);
          return {
            symbol: asset.symbol,
            name: asset.name,
            mark,
            closes: history.bars.map((bar) => bar.close),
          };
        }),
      );
      const series = histories
        .filter((item): item is PromiseFulfilledResult<{
          symbol: MarketSymbol;
          name: string;
          mark: NonNullable<ReturnType<typeof marks.get>>;
          closes: number[];
        }> => item.status === 'fulfilled')
        .map((item) => item.value);
      const optimized = optimizePaperAllocation(series, method, 20);
      if (!optimized) {
        toast.error('优化失败：有效历史序列不足');
        return;
      }
      const confirmed = window.confirm(
        [
          `将用“${optimized.title}”覆盖当前虚拟账户。`,
          optimized.summary,
          '基于近半年公开日线收益统计；不是未来收益保证。是否继续？',
        ].join('\n'),
      );
      if (!confirmed) return;
      const draft = applyMultiLegTargetDraft({
        virtualCapital: sandbox.virtualCapital,
        feeBps: account.feeBps,
        legs: optimized.legs,
        emergencyPaused: sandbox.emergencyPaused,
        sourceLabel: `优化器 · ${optimized.title}`,
      });
      await onAccountChange(draft.account);
      if (draft.ok) {
        if (optimized.legs[0]) setSymbol(optimized.legs[0].symbol);
        toast.success(draft.message);
      } else {
        toast.error(draft.message);
      }
    } catch (error) {
      toast.error(`优化器失败：${(error as Error).message}`);
    } finally {
      setOptimizerLoading(false);
    }
  };

  return (
    <div className="paper-desk">
      <section className={`paper-banner ${sandbox.emergencyPaused ? 'paused' : ''}`}>
        <div>
          <h3>虚拟券商 · Paper Desk</h3>
          <p>
            按公开日线收盘价即时模拟成交 · 手续费 {account.feeBps}bp · 单次≤{sandbox.maxSingleTradePct}% · 单日亏损线 {sandbox.maxDailyLossPct}%
            · 永不发送真实订单
            {selectedSymbol && tradableSymbols.has(selectedSymbol as MarketSymbol)
              ? ` · 已从自选带入 ${selectedSymbol}`
              : ''}
          </p>
        </div>
        <div className="paper-banner-actions">
          <button
            className="rw-secondary"
            disabled={saving || submitting || !canImportBacktest}
            onClick={() => void importBacktestDraft()}
            title={canImportRotation
              ? `导入轮动持仓 ${rotationLegs.map((leg) => leg.symbol).join('/')}`
              : canImportBacktest
                ? `导入 ${result?.asset.symbol} 末仓 ${lastBacktestPosition?.toFixed(1)}%`
                : '需要 ETF 回测结果且有公开日线报价'}
          >
            <FlaskConical size={14} />
            {canImportRotation ? '导入轮动持仓' : '导入回测末仓'}
          </button>
          <button className="rw-secondary" disabled={saving || submitting} onClick={() => void togglePause()}>
            {sandbox.emergencyPaused ? <PlayCircle size={14} /> : <PauseCircle size={14} />}
            {sandbox.emergencyPaused ? '恢复虚拟下单' : '紧急暂停'}
          </button>
          <button className="rw-secondary" disabled={saving || submitting} onClick={() => void resetBook()}>
            <RotateCcw size={14} />重置账户
          </button>
        </div>
      </section>

      <section className="paper-metrics" aria-label="虚拟账户指标">
        <div className="paper-metric"><span>权益</span><strong>{money(snapshot.equity)}</strong><small>初始 {money(account.initialCapital)}</small></div>
        <div className="paper-metric"><span>现金</span><strong>{money(snapshot.account.cash)}</strong><small>{snapshot.cashPercent.toFixed(1)}%</small></div>
        <div className="paper-metric"><span>市值</span><strong>{money(snapshot.marketValue)}</strong><small>敞口 {snapshot.openRiskPercent.toFixed(1)}%</small></div>
        <div className="paper-metric"><span>浮动盈亏</span><strong className={tone(snapshot.unrealizedPnl)}>{money(snapshot.unrealizedPnl)}</strong><small>已实现 {money(account.realizedPnl)}</small></div>
        <div className="paper-metric"><span>日内盈亏</span><strong className={tone(snapshot.dayPnl)}>{money(snapshot.dayPnl)}</strong><small className={tone(snapshot.dayPnlPct)}>{signed(snapshot.dayPnlPct)}</small></div>
        <div className="paper-metric"><span>状态</span><strong className={sandbox.emergencyPaused ? 'negative' : 'positive'}>{sandbox.emergencyPaused ? '已暂停' : '可下单'}</strong><small>真实交易关闭</small></div>
      </section>

      <section className="paper-panel">
        <header className="paper-panel-head">
          <h4>Equity History</h4>
          <small>{equityHistory.length} 个本地快照</small>
        </header>
        <div className="paper-panel-body">
          {equityHistory.length < 2 ? (
            <p style={{ margin: 0, color: '#888', fontSize: 12 }}>权益曲线将在账户变化后自动记录；当前快照不足。</p>
          ) : (
            <>
              <div style={{ display: 'grid', gap: 4 }}>
                {equityHistory.slice(-8).map((point) => {
                  const width = Math.max(4, Math.min(100, (point.equity / Math.max(account.initialCapital, 1)) * 50));
                  return (
                    <div key={point.at} style={{ display: 'grid', gridTemplateColumns: '140px 1fr 90px', gap: 8, alignItems: 'center', fontSize: 11 }}>
                      <span style={{ color: '#888', fontFamily: 'var(--os-mono, Consolas, monospace)' }}>
                        {new Date(point.at).toLocaleString('zh-CN', { hour12: false })}
                      </span>
                      <div style={{ height: 8, background: '#1a1a1a', borderRadius: 99, overflow: 'hidden' }}>
                        <div style={{ width: `${width}%`, height: '100%', background: 'linear-gradient(90deg, #ff6b00, #00c853)' }} />
                      </div>
                      <strong style={{ textAlign: 'right', fontFamily: 'var(--os-mono, Consolas, monospace)' }}>{money(point.equity)}</strong>
                    </div>
                  );
                })}
              </div>
              <button
                type="button"
                className="rw-secondary"
                style={{ marginTop: 10 }}
                onClick={() => setEquityHistory(clearPaperEquityHistory())}
              >
                清空权益历史
              </button>
            </>
          )}
        </div>
      </section>

      <section className="paper-panel">
        <header className="paper-panel-head">
          <h4>Book Risk</h4>
          <small>{bookRisk.summary}</small>
        </header>
        <div className="paper-panel-body">
          <div className="paper-metrics" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
            <div className="paper-metric"><span>头部权重</span><strong>{bookRisk.topWeightPercent.toFixed(1)}%</strong><small>{bookRisk.topSymbol ?? '—'}</small></div>
            <div className="paper-metric"><span>分散度</span><strong>{bookRisk.diversificationScore.toFixed(0)}</strong><small>HHI {bookRisk.herfindahl.toFixed(3)}</small></div>
            <div className="paper-metric"><span>浮盈占比</span><strong className={tone(bookRisk.unrealizedPnlPct)}>{signed(bookRisk.unrealizedPnlPct)}</strong><small>相对权益</small></div>
            <div className="paper-metric"><span>风险提示</span><strong style={{ fontSize: 14 }}>{bookRisk.warnings.length}</strong><small>条集中度/回撤警告</small></div>
          </div>
          {bookRisk.warnings.length > 0 && (
            <ul style={{ margin: '10px 0 0', paddingLeft: 18, color: '#ffb300', fontSize: 11, lineHeight: 1.55 }}>
              {bookRisk.warnings.map((warning) => <li key={warning}>{warning}</li>)}
            </ul>
          )}
        </div>
      </section>

      {kelly && (
        <section className="paper-panel">
          <header className="paper-panel-head">
            <h4>Kelly Sizing</h4>
            <small>来自当前回测样本外 · 非自动下单</small>
          </header>
          <div className="paper-panel-body">
            <div className="paper-metrics" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
              <div className="paper-metric"><span>半 Kelly</span><strong>{kelly.halfKellyPercent.toFixed(1)}%</strong><small>推荐参考</small></div>
              <div className="paper-metric"><span>1/4 Kelly</span><strong>{kelly.quarterKellyPercent.toFixed(1)}%</strong><small>更保守</small></div>
              <div className="paper-metric"><span>建议仓位</span><strong>{kelly.recommendedPercent.toFixed(1)}%</strong><small>{kelly.cappedBySandbox ? '已被沙盒上限截断' : '未超单次上限'}</small></div>
              <div className="paper-metric"><span>超额/波动</span><strong>{kelly.edgeAnnualPercent.toFixed(1)}%</strong><small>σ {kelly.volatilityAnnualPercent.toFixed(1)}%</small></div>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="rw-secondary"
                disabled={kelly.recommendedPercent <= 0}
                onClick={() => {
                  setQtyMode('percent');
                  setPercent(String(kelly.recommendedPercent));
                  setSide('buy');
                  setTicketFlash(true);
                  window.setTimeout(() => setTicketFlash(false), 900);
                }}
              >
                填入半 Kelly 到下单票
              </button>
              <button
                type="button"
                className="rw-secondary"
                disabled={kelly.quarterKellyPercent <= 0}
                onClick={() => {
                  setQtyMode('percent');
                  setPercent(String(Math.min(kelly.quarterKellyPercent, sandbox.maxSingleTradePct)));
                  setSide('buy');
                }}
              >
                填入 1/4 Kelly
              </button>
            </div>
            <p style={{ margin: '8px 0 0', color: '#888', fontSize: 11 }}>{kelly.summary}</p>
          </div>
        </section>
      )}

      {covarianceRisk && (
        <section className="paper-panel">
          <header className="paper-panel-head">
            <h4>Covariance Risk</h4>
            <small>{covLoading ? '更新历史中…' : covarianceRisk.summary}</small>
          </header>
          <div className="paper-panel-body">
            <div className="paper-metrics" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
              <div className="paper-metric"><span>组合年化波动</span><strong>{covarianceRisk.portfolioVolPercent.toFixed(1)}%</strong><small>样本协方差</small></div>
              <div className="paper-metric"><span>平均相关</span><strong>{covarianceRisk.pairwiseAvgCorrelation.toFixed(2)}</strong><small>持仓两两</small></div>
              <div className="paper-metric"><span>最大风险贡献</span><strong>{covarianceRisk.contributions[0]?.riskContributionPercent.toFixed(1) ?? '—'}%</strong><small>{covarianceRisk.contributions[0]?.symbol ?? '—'}</small></div>
            </div>
            <div className="paper-table" style={{ marginTop: 10 }}>
              <table className="paper-table">
                <thead>
                  <tr>
                    <th>标的</th>
                    <th>权重</th>
                    <th>边际风险</th>
                    <th>风险贡献</th>
                  </tr>
                </thead>
                <tbody>
                  {covarianceRisk.contributions.map((row) => (
                    <tr key={row.symbol}>
                      <td>{row.symbol}</td>
                      <td>{row.weightPercent.toFixed(1)}%</td>
                      <td>{row.marginalRiskPercent.toFixed(2)}%</td>
                      <td>{row.riskContributionPercent.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      <section className="paper-panel">
        <header className="paper-panel-head">
          <h4>Risk Budget</h4>
          <small>{riskBudget.summary}</small>
        </header>
        <div className="paper-panel-body">
          <div className="paper-metrics" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
            {riskBudget.rules.map((rule) => (
              <div key={rule.id} className="paper-metric">
                <span>{rule.label}</span>
                <strong className={rule.breached ? 'negative' : 'positive'}>
                  {rule.actualPercent.toFixed(1)}%
                </strong>
                <small>{rule.detail}</small>
              </div>
            ))}
          </div>
          {riskBudget.breachCount > 0 && (
            <p style={{ margin: '8px 0 0', color: '#ffb300', fontSize: 11 }}>
              建议至少保留现金 {riskBudget.suggestedCashPercent}%；可在优化器中选择“高现金观察”或手动减仓。
            </p>
          )}
        </div>
      </section>

      <section className="paper-panel">
        <header className="paper-panel-head">
          <h4>Daily Journal</h4>
          <small>{dailyJournal.length} 个交易日记录</small>
        </header>
        <div className="paper-panel-body" style={{ padding: 0 }}>
          {dailyJournal.length === 0 ? (
            <div className="paper-empty">暂无日报</div>
          ) : (
            <table className="paper-table">
              <thead>
                <tr>
                  <th>日期</th>
                  <th>权益</th>
                  <th>日内</th>
                  <th>成交/拒绝</th>
                  <th>费用</th>
                  <th>预算触发</th>
                </tr>
              </thead>
              <tbody>
                {[...dailyJournal].reverse().slice(0, 14).map((entry) => (
                  <tr key={entry.date}>
                    <td>{entry.date}</td>
                    <td>{money(entry.equity)}</td>
                    <td className={tone(entry.dayPnl)}>{money(entry.dayPnl)}</td>
                    <td>{entry.fillCount}/{entry.rejectCount}</td>
                    <td>{money(entry.feeTotal)}</td>
                    <td className={entry.breachCount ? 'negative' : 'positive'}>{entry.breachCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section className="paper-panel">
        <header className="paper-panel-head">
          <h4>TCA</h4>
          <small>{tca.summary}</small>
        </header>
        <div className="paper-panel-body">
          <div className="paper-metrics" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
            <div className="paper-metric"><span>成交/拒绝</span><strong>{tca.fillCount}/{tca.rejectCount}</strong><small>虚拟订单</small></div>
            <div className="paper-metric"><span>费用拖累</span><strong className="negative">{tca.feeDragPercent.toFixed(2)}%</strong><small>¥{tca.totalFees.toFixed(2)}</small></div>
            <div className="paper-metric"><span>换手</span><strong>{tca.turnoverPercent.toFixed(1)}%</strong><small>相对初始本金</small></div>
            <div className="paper-metric"><span>卖出胜率</span><strong>{tca.winRatePercent === null ? '—' : `${tca.winRatePercent.toFixed(1)}%`}</strong><small>相对同标的均买价</small></div>
          </div>
        </div>
      </section>

      {allocationTemplates.length > 0 && (
        <section className="paper-panel">
          <header className="paper-panel-head">
            <h4>Allocator / Optimizer</h4>
            <small>固定模板 + 透明优化 · 二次确认后覆盖账户</small>
          </header>
          <div className="paper-panel-body">
            <div className="td-modules">
              {allocationTemplates.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  disabled={saving || submitting || sandbox.emergencyPaused || optimizerLoading}
                  onClick={() => void applyAllocation(template.id)}
                  title={template.detail}
                >
                  {template.title}
                </button>
              ))}
              {([
                ['equal_weight', '等权优化'],
                ['inverse_vol', '逆波动'],
                ['mean_variance', '均值方差'],
              ] as Array<[OptimizerMethod, string]>).map(([method, label]) => (
                <button
                  key={method}
                  type="button"
                  disabled={saving || submitting || sandbox.emergencyPaused || optimizerLoading}
                  onClick={() => void runOptimizer(method)}
                >
                  {optimizerLoading ? '优化中…' : label}
                </button>
              ))}
            </div>
            <p style={{ margin: '8px 0 0', color: '#777', fontSize: 11 }}>
              模板与优化器都只生成虚拟再平衡草稿；优化基于近半年公开日线，不是未来收益保证，也不会打开真实交易。
            </p>
          </div>
        </section>
      )}

      <div className="paper-grid">
        <section className={`paper-panel ${ticketFlash ? 'ticket-flash' : ''}`}>
          <header className="paper-panel-head">
            <h4>Order Ticket</h4>
            <small>{mark ? `${mark.price.toFixed(3)} · ${mark.date ?? '—'}` : '无报价'}</small>
          </header>
          <div className="paper-panel-body">
            <div className="paper-form">
              <label>
                标的
                <select value={symbol} onChange={(event) => setSymbol(event.target.value as MarketSymbol)}>
                  {assets.map((item) => (
                    <option key={item.symbol} value={item.symbol}>{item.symbol} · {item.name}</option>
                  ))}
                </select>
              </label>
              {selectedSymbol && !tradableSymbols.has(selectedSymbol as MarketSymbol) && (
                <div style={{ display: 'flex', gap: 6, color: '#ffb300', fontSize: 11 }}>
                  <AlertTriangle size={14} />
                  自选 {selectedSymbol} 为指数/不可交易诊断标的，未写入下单票
                </div>
              )}
              <div className="paper-side-toggle" role="group" aria-label="买卖方向">
                <button type="button" className={side === 'buy' ? 'active buy' : ''} onClick={() => setSide('buy')}>买入</button>
                <button type="button" className={side === 'sell' ? 'active sell' : ''} onClick={() => setSide('sell')}>卖出</button>
              </div>
              <div className="paper-mode-toggle" role="group" aria-label="数量模式">
                <button type="button" className={qtyMode === 'percent' ? 'active' : ''} onClick={() => setQtyMode('percent')}>占权益%</button>
                <button type="button" className={qtyMode === 'notional' ? 'active' : ''} onClick={() => setQtyMode('notional')}>金额</button>
                <button type="button" className={qtyMode === 'shares' ? 'active' : ''} onClick={() => setQtyMode('shares')}>股数</button>
              </div>
              <div className="paper-mode-toggle" role="group" aria-label="成交模式">
                <button type="button" className={fillMode === 'last_close' ? 'active' : ''} onClick={() => setFillMode('last_close')}>最新收盘</button>
                <button type="button" className={fillMode === 'next_open_proxy' ? 'active' : ''} onClick={() => setFillMode('next_open_proxy')}>下一根K线</button>
                <button type="button" className={fillMode === 'limit' ? 'active' : ''} onClick={() => {
                  setFillMode('limit');
                  if (!limitPrice && mark) setLimitPrice(mark.price.toFixed(3));
                }}>限价单</button>
              </div>
              {fillMode === 'limit' && (
                <label>
                  限价
                  <input type="number" min="0.001" step="0.001" value={limitPrice} onChange={(event) => setLimitPrice(event.target.value)} />
                </label>
              )}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="rw-secondary" disabled={submitting || saving} onClick={() => void flushWorkingOrders()}>
                  处理挂单
                </button>
                <button type="button" className="rw-secondary" disabled={submitting || saving} onClick={() => void cancelAllWorking()}>
                  取消全部挂单
                </button>
              </div>
              {qtyMode === 'percent' && (
                <label>
                  占当前权益 %
                  <input type="number" min="0.1" max={sandbox.maxSingleTradePct} step="0.1" value={percent} onChange={(event) => setPercent(event.target.value)} />
                </label>
              )}
              {qtyMode === 'notional' && (
                <label>
                  名义金额（元）
                  <input type="number" min="100" step="100" value={notional} onChange={(event) => setNotional(event.target.value)} />
                </label>
              )}
              {qtyMode === 'shares' && (
                <label>
                  股数
                  <input type="number" min="1" step="1" value={shares} onChange={(event) => setShares(event.target.value)} />
                </label>
              )}
              <div className="paper-preview">
                <div>参考价 <b>{mark ? mark.price.toFixed(3) : '—'}</b> · 来源 <b>{mark?.provider ?? '不可用'}</b></div>
                <div>预估数量 <b>{preview ? preview.qty.toFixed(3) : '—'}</b></div>
                <div>预估成交额 <b>{preview ? money(preview.gross) : '—'}</b> · 费 <b>{preview ? money(preview.fee) : '—'}</b></div>
                <div>{side === 'buy' ? '预计扣款' : '预计到账'} <b>{preview ? money(preview.total) : '—'}</b></div>
              </div>
              {sandbox.emergencyPaused && (
                <div style={{ display: 'flex', gap: 6, color: '#ff5252', fontSize: 11 }}>
                  <AlertTriangle size={14} />紧急暂停中，下单将被拒绝
                </div>
              )}
              <button
                type="button"
                className={`paper-submit ${side === 'sell' ? 'sell' : ''}`}
                disabled={submitting || saving || !mark}
                onClick={() => void submit()}
              >
                {submitting ? '提交中…' : side === 'buy' ? '虚拟买入' : '虚拟卖出'}
              </button>
            </div>
          </div>
        </section>

        <section className="paper-panel">
          <header className="paper-panel-head">
            <h4>Positions</h4>
            <small>{snapshot.positions.length} 只 · 按市值</small>
          </header>
          <div className="paper-panel-body" style={{ padding: 0 }}>
            {snapshot.positions.length === 0 ? (
              <div className="paper-empty">暂无持仓 · 用左侧票据下第一笔虚拟单</div>
            ) : (
              <table className="paper-table">
                <thead>
                  <tr>
                    <th>标的</th>
                    <th>数量</th>
                    <th>成本</th>
                    <th>现价</th>
                    <th>市值</th>
                    <th>浮盈</th>
                    <th>权重</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.positions.map((position) => (
                    <tr key={position.symbol}>
                      <td>
                        <button
                          type="button"
                          style={{ all: 'unset', cursor: 'pointer', color: '#eee' }}
                          onClick={() => setSymbol(position.symbol)}
                        >
                          {position.symbol}
                        </button>
                      </td>
                      <td>{position.quantity.toFixed(3)}</td>
                      <td>{position.avgPrice.toFixed(3)}</td>
                      <td>{position.marketPrice.toFixed(3)}</td>
                      <td>{money(position.marketValue)}</td>
                      <td className={tone(position.unrealizedPnl)}>{money(position.unrealizedPnl)}</td>
                      <td>{position.weightPercent.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>

      <section className="paper-panel">
        <header className="paper-panel-head">
          <h4>Paper Blotter</h4>
          <small>最近 {Math.min(account.orders.length, 30)} 笔 · 虚拟 only</small>
        </header>
        <div className="paper-panel-body" style={{ padding: 0 }}>
          {account.orders.length === 0 ? (
            <div className="paper-empty">还没有虚拟订单</div>
          ) : (
            <table className="paper-table">
              <thead>
                <tr>
                  <th>时间</th>
                  <th>状态</th>
                  <th>方向</th>
                  <th>标的</th>
                  <th>数量</th>
                  <th>价格</th>
                  <th>金额</th>
                  <th>费用</th>
                  <th>说明</th>
                </tr>
              </thead>
              <tbody>
                {account.orders.slice(0, 30).map((order) => (
                  <tr key={order.id}>
                    <td>{new Date(order.createdAt).toLocaleString('zh-CN', { hour12: false })}</td>
                    <td className={order.status === 'rejected' ? 'rejected' : order.status === 'working' ? 'neutral' : order.side}>
                      {order.status === 'filled' ? '成交' : order.status === 'working' ? '挂单' : '拒绝'}
                    </td>
                    <td className={order.side}>{order.side === 'buy' ? '买' : '卖'}</td>
                    <td>{order.symbol}</td>
                    <td>{order.filledShares || order.requestedShares || '—'}</td>
                    <td>{order.fillPrice ? order.fillPrice.toFixed(3) : '—'}</td>
                    <td>{order.notional ? money(order.notional) : '—'}</td>
                    <td>{order.fee ? money(order.fee) : '—'}</td>
                    <td title={order.rejectReason ?? order.markSource}>
                      {order.rejectReason ?? `${order.fillMode === 'next_open_proxy' ? '下一根K线 · ' : order.fillMode === 'limit' ? '限价 · ' : ''}${order.markSource}`}
                      {order.status === 'working' && (
                        <>
                          {' · '}
                          <button className="rw-text-link" disabled={submitting || saving} onClick={() => void cancelOneWorking(order.id)}>
                            取消
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <article className="rw-panel rw-locked-real" style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <LockKeyhole size={20} />
        <div>
          <h3 style={{ margin: '0 0 4px', fontSize: 14 }}>安全边界仍然关闭真实交易</h3>
          <p style={{ margin: 0, color: '#888', fontSize: 12, lineHeight: 1.55 }}>
            本台仅在本地/云端同步虚拟持仓与订单审计。成交价取自公开日线收盘，不是盘中实时。
            紧急暂停、单次上限与单日亏损线会真正拒绝下单。序列化字段：{Object.keys(serializePaperAccount(account)).join(' · ')}
          </p>
          <p style={{ margin: '6px 0 0', color: '#00c853', fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <ShieldCheck size={13} />virtualOnly=true · realTradingEnabled=false
          </p>
        </div>
      </article>
    </div>
  );
}

export function PaperSessionStrip({
  snapshot,
  emergencyPaused,
  onOpenExecution,
}: {
  snapshot: ReturnType<typeof markAccount>;
  emergencyPaused: boolean;
  onOpenExecution: () => void;
}) {
  return (
    <div className="paper-session-strip" role="status" aria-label="虚拟账户状态条">
      <span className={`tag ${emergencyPaused ? 'paused' : ''}`}>
        {emergencyPaused ? '虚拟暂停' : '虚拟账户'}
      </span>
      <span>权益<strong>{money(snapshot.equity)}</strong></span>
      <span>现金<strong>{money(snapshot.account.cash)}</strong></span>
      <span>市值<strong>{money(snapshot.marketValue)}</strong></span>
      <span className={tone(snapshot.dayPnl)}>
        日内<strong>{money(snapshot.dayPnl)}</strong>
      </span>
      <span>实盘<strong className="negative">关闭</strong></span>
      <button type="button" onClick={onOpenExecution}>打开交易台</button>
    </div>
  );
}
