import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  BarChart3,
  BookOpenCheck,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  FlaskConical,
  Gauge,
  HeartPulse,
  LockKeyhole,
  PauseCircle,
  PlayCircle,
  RotateCcw,
  Scale,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';

import { formatCurrency } from './simulation';
import type {
  ExperienceMode,
  SandboxSettings,
  SimulationPoint,
  TeachingSimulationResult,
} from './types';

type ExplanationLevel = 'summary' | 'plain' | 'professional';

interface StarterLabProps {
  mode: ExperienceMode;
  result: TeachingSimulationResult | null;
  sandbox: SandboxSettings;
  sandboxSaving: boolean;
  onOpenWizard: () => void;
  onRunAgain: () => void;
  onSandboxChange: (next: SandboxSettings) => Promise<void>;
}

function EquityCurve({ points, mode }: { points: SimulationPoint[]; mode: ExperienceMode }) {
  const width = 760;
  const height = 230;
  const padding = 20;
  const allValues = points.flatMap((point) => [point.strategyValue, point.benchmarkValue]);
  const minimum = Math.min(...allValues) * 0.97;
  const maximum = Math.max(...allValues) * 1.03;
  const x = (index: number) => padding + (index / (points.length - 1)) * (width - padding * 2);
  const y = (value: number) => height - padding - ((value - minimum) / (maximum - minimum)) * (height - padding * 2);
  const path = (key: 'strategyValue' | 'benchmarkValue') => points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${x(index).toFixed(1)} ${y(point[key]).toFixed(1)}`).join(' ');

  return (
    <div className="starter-chart-wrap">
      <div className="starter-chart-legend"><span className="strategy">教学策略</span><span className="benchmark">简单持有基准</span><small>合成数据</small></div>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="教学策略与简单持有基准的合成资金曲线">
        {[0.25, 0.5, 0.75].map((ratio) => <line key={ratio} x1={padding} x2={width - padding} y1={height * ratio} y2={height * ratio} className="grid" />)}
        <path d={path('benchmarkValue')} className="benchmark-line" />
        <path d={path('strategyValue')} className="strategy-line" />
        <circle cx={x(points.length - 1)} cy={y(points.at(-1)?.strategyValue ?? 0)} r="5" className="strategy-dot" />
      </svg>
      {mode === 'professional' && (
        <details className="starter-raw-details"><summary>查看生成逻辑与数据说明</summary><p>月收益由固定漂移、可重复周期项和一次预设冲击组成。没有随机搜索参数，也没有使用真实行情。正式历史回测模块会另行记录数据快照、手续费和样本外区间。</p></details>
      )}
    </div>
  );
}

function EmptyStarter({ onOpenWizard }: { onOpenWizard: () => void }) {
  return (
    <section className="starter-empty" data-tour="first-backtest">
      <span><FlaskConical size={26} /></span>
      <div><small>第一次只需要 2 分钟</small><h2>用虚拟资金完成第一次教学模拟</h2><p>回答五个简单问题，系统会生成演示方案，并把收益、最难受的亏损和不可靠之处都讲清楚。</p></div>
      <button onClick={onOpenWizard}><Sparkles size={17} />带我完成第一次回测<ChevronRight size={16} /></button>
    </section>
  );
}

export default function StarterLab({
  mode,
  result,
  sandbox,
  sandboxSaving,
  onOpenWizard,
  onRunAgain,
  onSandboxChange,
}: StarterLabProps) {
  const [explanation, setExplanation] = useState<ExplanationLevel>('summary');
  const [riskCapital, setRiskCapital] = useState(sandbox.virtualCapital);

  useEffect(() => {
    setRiskCapital(sandbox.virtualCapital);
  }, [sandbox.virtualCapital]);

  const translatedRisk = useMemo(() => {
    if (!result) return null;
    const loss = riskCapital * result.maxDrawdown / 100;
    return { loss, remaining: riskCapital - loss };
  }, [result, riskCapital]);

  if (!result) return <EmptyStarter onOpenWizard={onOpenWizard} />;

  const beatsBenchmark = result.totalReturn > result.benchmarkReturn;
  const updateSandbox = (patch: Partial<SandboxSettings>) => onSandboxChange({
    ...sandbox,
    ...patch,
    virtualOnly: true,
    realTradingEnabled: false,
    updatedAt: new Date().toISOString(),
  });

  return (
    <section className={`starter-lab starter-mode-${mode}`}>
      <header className="starter-lab-head" data-tour="first-backtest">
        <div><span className="starter-eyebrow"><BookOpenCheck size={14} />零基础教学实验室</span><h2>{result.title}</h2><p>{result.marketLabel} · 透明合成数据 · 不构成投资建议</p></div>
        <div className="starter-head-actions"><span className="starter-private-badge"><LockKeyhole size={14} />研究仅自己可见</span><span className="starter-virtual-badge"><ShieldCheck size={14} />仅虚拟资金</span><button onClick={onRunAgain}><RotateCcw size={15} />重新运行</button></div>
      </header>

      <div className="starter-summary-grid">
        <article><span>教学目标</span><strong>学会看收益与风险</strong><small>不是寻找“必赚策略”</small></article>
        <article className={result.totalReturn >= 0 ? 'positive' : 'negative'}><span>模拟总收益</span><strong>{result.totalReturn >= 0 ? '+' : ''}{result.totalReturn}%</strong><small>{formatCurrency(sandbox.virtualCapital)} → {formatCurrency(result.finalValue)}</small></article>
        <article className="negative"><span>最严重的暂时亏损</span><strong>-{result.maxDrawdown}%</strong><small>{result.recoveryMonths === null ? '演示期内没有恢复高点' : `约 ${result.recoveryMonths} 个月恢复`}</small></article>
        <article className={beatsBenchmark ? 'positive' : 'warning'}><span>相比简单持有</span><strong>{beatsBenchmark ? '本段路径更好' : '没有明显更好'}</strong><small>基准收益 {result.benchmarkReturn}%</small></article>
      </div>

      <div className="starter-main-grid">
        <article className="starter-card starter-result-card" data-tour="result-explanation">
          <div className="starter-card-head"><div><span>RESULT EXPLANATION</span><h3>这次结果怎么理解？</h3></div><BarChart3 size={19} /></div>
          <div className="starter-explanation-tabs" role="tablist" aria-label="解释层级">
            <button className={explanation === 'summary' ? 'active' : ''} onClick={() => setExplanation('summary')}>一句话</button>
            <button className={explanation === 'plain' ? 'active' : ''} onClick={() => setExplanation('plain')}>小白解释</button>
            <button className={explanation === 'professional' ? 'active' : ''} onClick={() => setExplanation('professional')}>专业数据</button>
          </div>
          <div className={`starter-explanation ${explanation}`}>
            {explanation === 'summary' && <><Sparkles size={20} /><p>这段教学路径{result.totalReturn >= 0 ? '赚了钱' : '出现亏损'}，但中间最多暂时下跌 {result.maxDrawdown}%；{beatsBenchmark ? '暂时跑赢简单持有，也不能证明未来有效。' : '还不如简单持有，复杂方法没有显示出足够价值。'}</p></>}
            {explanation === 'plain' && <><CircleDollarSign size={20} /><p>如果投入 {formatCurrency(sandbox.virtualCapital)} 虚拟资金，结束时约为 {formatCurrency(result.finalValue)}；最难受的阶段可能暂时只剩约 {formatCurrency(result.worstValue)}。这不是最终一定亏这么多，而是途中可能经历的压力。</p></>}
            {explanation === 'professional' && <div className="starter-professional-metrics"><div><span>总收益</span><b>{result.totalReturn}%</b></div><div><span>最大回撤</span><b>{result.maxDrawdown}%</b></div><div><span>年化波动率</span><b>{result.annualVolatility}%</b></div><div><span>Sharpe</span><b>{result.sharpe}</b></div><div><span>基准收益</span><b>{result.benchmarkReturn}%</b></div><div><span>恢复期</span><b>{result.recoveryMonths === null ? '未恢复' : `${result.recoveryMonths} 月`}</b></div></div>}
          </div>
          {mode !== 'beginner' && <EquityCurve points={result.points} mode={mode} />}
        </article>

        <article className="starter-card starter-risk-card" data-tour="risk-translator">
          <div className="starter-card-head"><div><span>RISK TRANSLATOR</span><h3>风险翻译器</h3></div><Scale size={19} /></div>
          <p>把抽象百分比换成你能感受到的金额。</p>
          <div className="starter-risk-presets">{[10_000, 100_000, 1_000_000].map((value) => <button key={value} className={riskCapital === value ? 'active' : ''} onClick={() => setRiskCapital(value)}>{value === 10_000 ? '1 万' : value === 100_000 ? '10 万' : '100 万'}</button>)}</div>
          <input aria-label="投入金额" type="range" min="10000" max="1000000" step="10000" value={riskCapital} onChange={(event) => setRiskCapital(Number(event.target.value))} />
          <div className="starter-risk-amount"><span>假设投入</span><strong>{formatCurrency(riskCapital)}</strong></div>
          {translatedRisk && <div className="starter-risk-story"><TrendingDown size={24} /><p>按本次最大回撤 <b>{result.maxDrawdown}%</b>，最差阶段可能暂时亏损约 <b>{formatCurrency(translatedRisk.loss)}</b>，账户约剩 <strong>{formatCurrency(translatedRisk.remaining)}</strong>。{result.recoveryMonths === null ? '演示期内没有回到原高点。' : `合成路径约用 ${result.recoveryMonths} 个月恢复。`}</p></div>}
        </article>
      </div>

      <div className="starter-main-grid lower">
        <article className="starter-card starter-health-card" data-tour="strategy-health">
          <div className="starter-card-head"><div><span>STRATEGY CHECKUP</span><h3>策略体检报告</h3></div><HeartPulse size={19} /></div>
          <div className="starter-health-list">{result.health.map((item) => <div key={item.label}><span>{item.label}</span><b className={item.tone}>{item.rating}</b><small>{item.detail}</small></div>)}</div>
          <div className="starter-health-conclusion"><AlertTriangle size={18} /><div><span>综合结论</span><strong>{result.conclusion}</strong></div></div>
        </article>

        <article className="starter-card starter-skeptic-card">
          <div className="starter-card-head"><div><span>AI SKEPTIC</span><h3>AI 反忽悠助手</h3></div><AlertOctagon size={19} /></div>
          <div className="starter-reasons support"><h4><CheckCircle2 size={15} />支持理由</h4>{result.supportReasons.map((reason) => <p key={reason}>{reason}</p>)}</div>
          <div className="starter-reasons challenge"><h4><AlertTriangle size={15} />反对理由</h4>{result.challengeReasons.map((reason) => <p key={reason}>{reason}</p>)}</div>
        </article>
      </div>

      <article className={`starter-card starter-sandbox ${sandbox.emergencyPaused ? 'paused' : ''}`} data-tour="safety-sandbox">
        <div className="starter-card-head"><div><span>SAFETY SANDBOX</span><h3>安全沙盒</h3><p>当前只能使用虚拟资金；个人研究默认私有，公开分享功能保持关闭。</p></div><span className="starter-virtual-badge"><ShieldCheck size={14} />模拟数据</span></div>
        <div className="starter-sandbox-grid">
          <div><Activity size={17} /><span>运行状态</span><b>{sandbox.emergencyPaused ? '已暂停' : '仅模拟运行'}</b></div>
          <div><CircleDollarSign size={17} /><span>虚拟资金</span><b>{formatCurrency(sandbox.virtualCapital)}</b></div>
          <div><Gauge size={17} /><span>单次上限</span><b>{sandbox.maxSingleTradePct}%</b><div className="starter-mini-options">{[5, 10, 20].map((value) => <button key={value} disabled={sandboxSaving} className={sandbox.maxSingleTradePct === value ? 'active' : ''} onClick={() => updateSandbox({ maxSingleTradePct: value })}>{value}%</button>)}</div></div>
          <div><TrendingDown size={17} /><span>单日亏损线</span><b>{sandbox.maxDailyLossPct}%</b><div className="starter-mini-options">{[1, 3, 5].map((value) => <button key={value} disabled={sandboxSaving} className={sandbox.maxDailyLossPct === value ? 'active' : ''} onClick={() => updateSandbox({ maxDailyLossPct: value })}>{value}%</button>)}</div></div>
          <div><ShieldCheck size={17} /><span>真实交易</span><b className="locked">永久默认关闭</b></div>
        </div>
        <button className={`starter-emergency ${sandbox.emergencyPaused ? 'resume' : ''}`} disabled={sandboxSaving} onClick={() => updateSandbox({ emergencyPaused: !sandbox.emergencyPaused })}>{sandbox.emergencyPaused ? <PlayCircle size={18} /> : <PauseCircle size={18} />}{sandbox.emergencyPaused ? '恢复虚拟模拟' : '立即暂停全部模拟'}</button>
      </article>
    </section>
  );
}
