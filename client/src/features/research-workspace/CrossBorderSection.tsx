import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CircleDollarSign,
  ExternalLink,
  FileWarning,
  FlaskConical,
  Globe2,
  LockKeyhole,
  ShieldAlert,
  XCircle,
} from 'lucide-react';

import { crossBorderAuditResult as audit } from './cross-border-audit-result';
import type { BacktestRequest, MarketSymbol } from '@shared/market-research.interface';

interface CrossBorderSectionProps {
  request: BacktestRequest;
  onRequestChange: (next: BacktestRequest) => void;
  onRun: (override?: BacktestRequest) => Promise<void>;
  onNavigate: (section: 'research') => void;
}

const gateLabels: Record<string, string> = {
  official_identity_and_fee_coverage: '官方身份与费率覆盖',
  historical_price_coverage: '历史价格覆盖',
  historical_nav_iopv_coverage: '逐时IOPV覆盖',
  three_year_window_count: '完整三年窗口',
  positive_three_year_window_fraction: '正收益窗口占比',
  best_year_positive_profit_share: '最佳年份贡献集中度',
  best_carrier_positive_profit_share: '最佳载体贡献集中度',
  three_x_cost_does_not_reverse: '三倍交易成本',
  premium_threshold_neighbours: '溢价阈值邻域',
  trend_neighbours: '趋势参数邻域',
  max_drawdown: '最大回撤',
  longest_underwater_days: '最长恢复期',
  average_idle_cash_percent: '平均闲置现金',
  fx_attribution: '汇率归因',
  premium_attribution: '溢价归因',
  simple_buy_and_hold_comparison: '简单持有基准',
};

const pct = (value: number | null, digits = 1) => value === null ? '—' : `${value >= 0 ? '+' : ''}${(value * 100).toFixed(digits)}%`;
const ratio = (value: number | boolean | null) => typeof value === 'boolean' ? (value ? '已完成' : '缺失') : value === null ? '—' : value >= 0 && value <= 1 ? `${(value * 100).toFixed(1)}%` : value.toFixed(0);
const money = (value: number) => `¥${value.toLocaleString('zh-CN', { maximumFractionDigits: 0 })}`;

const strategyLabels = {
  X1: { name: 'X1 · 标普500单指数', detail: '固定持有标普500境内载体，作为最简单的跨境基准。' },
  X2: { name: 'X2 · 标普/纳指各50%', detail: '固定权重组合，不根据历史收益改变配置。' },
  X3: { name: 'X3 · 200日趋势开关', detail: '趋势规则减少部分回撤，但随机检验没有证明它优于噪声。' },
} as const;

export default function CrossBorderSection({ request, onRequestChange, onRun, onNavigate }: CrossBorderSectionProps) {
  const [selectedStrategy, setSelectedStrategy] = useState<keyof typeof strategyLabels>('X2');
  const openDiagnostic = async (symbol: MarketSymbol) => {
    const next: BacktestRequest = {
      ...request,
      symbol,
      startDate: audit.evaluation.start,
      endDate: audit.evaluation.end,
      initialCapital: audit.evaluation.initialCapitalCny,
      feeBps: 3,
      slippageBps: 10,
    };
    onRequestChange(next);
    onNavigate('research');
    await onRun(next);
  };
  const comparisons = [
    { label: 'X1 标普500单指数', data: audit.strategies.X1, tone: 'sp500' },
    { label: 'X2 标普/纳指各50%', data: audit.strategies.X2, tone: 'mixed' },
    { label: 'X3 200日趋势开关', data: audit.strategies.X3, tone: 'trend' },
    { label: '黄金ETF 518880', data: audit.benchmarks['518880黄金ETF'], tone: 'gold' },
    { label: '低费率纳指 QQQM（人民币）', data: audit.benchmarks.QQQM_CNY, tone: 'benchmark' },
  ];
  const maxEnding = Math.max(...comparisons.map((item) => item.data.endingValue ?? 0));

  return (
    <div className="rw-stack cb-page">
      <section className="cb-head">
        <div>
          <span className="rw-eyebrow"><Globe2 size={13} />CROSS-BORDER ETF · LOCKED RESEARCH</span>
          <h2>纳指100 / 标普500跨境ETF</h2>
          <p>严格动作是现金。价格上涨真实存在，但逐时 IOPV 缺失，无法证明买入溢价低于冻结的 2% 门槛。</p>
        </div>
        <div className="cb-policy">
          <span>当前策略动作</span>
          <strong><CircleDollarSign size={26} />现金</strong>
          <small>前向观察未授权 · 实盘关闭</small>
        </div>
      </section>

      <section className="rw-panel cb-strategy-picker">
        <header className="rw-panel-head"><div><span>LOCKED STRUCTURES</span><h3>切换 X1 / X2 / X3 冻结结构</h3><p>这里只切换诊断视图，不会偷偷改参数，也不会把历史赢家变成买入信号。</p></div><LockKeyhole size={20} /></header>
        <div className="cb-strategy-tabs" role="tablist" aria-label="跨境ETF冻结策略">
          {(Object.keys(strategyLabels) as Array<keyof typeof strategyLabels>).map((key) => (
            <button key={key} role="tab" aria-selected={selectedStrategy === key} className={selectedStrategy === key ? 'active' : ''} onClick={() => setSelectedStrategy(key)}>
              <span>{strategyLabels[key].name}</span>
              <b>{pct(audit.strategies[key].totalReturn)}</b>
            </button>
          ))}
        </div>
        <div className="cb-strategy-detail">
          <div><span>历史累计</span><strong>{pct(audit.strategies[selectedStrategy].totalReturn)}</strong></div>
          <div><span>年化</span><strong>{pct(audit.strategies[selectedStrategy].cagr)}</strong></div>
          <div><span>最大回撤</span><strong>{pct(audit.strategies[selectedStrategy].maxDrawdown)}</strong></div>
          <div><span>交易次数</span><strong>{audit.strategies[selectedStrategy].tradeCount}</strong></div>
          <p><AlertTriangle size={15} />{strategyLabels[selectedStrategy].detail} 当前统一结论仍是“仅研究、现金、禁止实盘”。</p>
        </div>
      </section>

      <div className="cb-kpis">
        <div><span>X2纯价格诊断</span><strong>{pct(audit.strategies.X2.totalReturn)}</strong><small>{money(audit.strategies.X2.endingValue)} · 非买入信号</small></div>
        <div><span>QQQM人民币基准</span><strong>{pct(audit.benchmarks.QQQM_CNY.totalReturn)}</strong><small>比X2高 {pct(audit.benchmarks.QQQM_CNY.totalReturn - audit.strategies.X2.totalReturn)}</small></div>
        <div><span>黄金ETF基准</span><strong>{pct(audit.benchmarks['518880黄金ETF'].totalReturn)}</strong><small>X2仅高 {pct(audit.strategies.X2.totalReturn - audit.benchmarks['518880黄金ETF'].totalReturn)}</small></div>
        <div><span>三年滚动窗口</span><strong>{audit.antiOverfit.rollingWindowCount} / {audit.antiOverfit.requiredRollingWindowCount}</strong><small>证据不足，门禁失败</small></div>
      </div>

      <section className="cb-alert" role="status">
        <ShieldAlert size={21} />
        <div><b>为什么收益为正仍不能买</b><p>513100 与 513650 自 2025 年以来分别有 {audit.selectedCarriers.find((item) => item.code === '513100')?.premiumWarningCountSince2025} 和 {audit.selectedCarriers.find((item) => item.code === '513650')?.premiumWarningCountSince2025} 次上交所溢价风险提示。收盘价与同标签净值存在时差，不能当成精确盘中溢价；严格规则因此失败关闭。</p></div>
      </section>

      <section className="rw-panel cb-comparison">
        <header className="rw-panel-head"><div><span>HONEST BASELINES</span><h3>同区间 1 万元结果</h3><p>{audit.evaluation.start} 至 {audit.evaluation.end}，计入100份整手、最低5元佣金和单边0.1%滑点；QQQM与黄金为简单基准。</p></div><FlaskConical size={20} /></header>
        <div className="cb-bars">
          {comparisons.map((item) => (
            <div key={item.label}>
              <span>{item.label}</span>
              <div><i className={item.tone} style={{ width: `${Math.max(2, ((item.data.endingValue ?? 0) / maxEnding) * 100)}%` }} /></div>
              <b>{money(item.data.endingValue ?? 0)}</b>
              <em>{pct(item.data.totalReturn)}</em>
            </div>
          ))}
        </div>
        <p className="cb-note"><AlertTriangle size={15} />X2 只比黄金多约 2.3 个百分点，却落后 QQQM 约 22.2 个百分点；这一小段相对黄金优势不足以覆盖溢价数据缺口和未来不确定性。</p>
      </section>

      <section className="rw-panel">
        <header className="rw-panel-head"><div><span>CARRIER AUDIT</span><h3>境内载体选择与当前风险</h3><p>载体在查看收益前按费率、流动性、公告风险和上市时间选择。</p></div><FileWarning size={20} /></header>
        <div className="rw-table-wrap"><table className="rw-table cb-carrier-table"><thead><tr><th>指数 / 载体</th><th>管+托费率</th><th>20日成交额</th><th>官方风险提示</th><th>同标签收盘/净值差</th><th>当前可买</th></tr></thead><tbody>
          {audit.selectedCarriers.map((item) => <tr key={item.code}><td><b>{item.indexFamily}</b><small>{item.code} · {item.name}</small></td><td>{pct(item.feeRate, 2)}</td><td>{money(item.averageAmount20dCny)}</td><td>{item.premiumWarningCountSince2025} 次</td><td>{pct(item.sameLabelCloseNavGap)}<small>不可作精确溢价</small></td><td className="negative">否</td></tr>)}
        </tbody></table></div>
        <div className="cb-actions">
          <button className="rw-secondary" onClick={() => void openDiagnostic('SP500_QDII')}><FlaskConical size={15} />打开513650日线诊断</button>
          <button className="rw-secondary" onClick={() => void openDiagnostic('NASDAQ100_QDII')}><FlaskConical size={15} />打开513100日线诊断</button>
        </div>
      </section>

      <section className="rw-two-col cb-audit-grid">
        <article className="rw-panel">
          <header className="rw-panel-head"><div><span>ANTI-OVERFIT</span><h3>反过拟合结果</h3></div><LockKeyhole size={20} /></header>
          <div className="cb-null-grid">
            <div><span>记录试验</span><b>{audit.antiOverfit.trialCount}</b></div>
            <div><span>随机置换</span><b>{audit.antiOverfit.permutationCount}</b><small>p={audit.antiOverfit.permutationPValue?.toFixed(2)}</small></div>
            <div><span>白噪声</span><b>{audit.antiOverfit.whiteNoiseCount}</b><small>p={audit.antiOverfit.whiteNoisePValue?.toFixed(2)}</small></div>
          </div>
          <p className="cb-fail-copy"><XCircle size={16} />p 值远高于常用显著性门槛，X3 的历史表现不能证明优于随机路径。</p>
        </article>
        <article className="rw-panel">
          <header className="rw-panel-head"><div><span>FORWARD GATE</span><h3>前向观察门禁</h3></div><ShieldAlert size={20} /></header>
          <div className="cb-gates">
            {audit.gates.map((gate) => <div key={gate.id} className={gate.passed ? 'pass' : 'fail'}>{gate.passed ? <CheckCircle2 size={15} /> : <XCircle size={15} />}<span>{gateLabels[gate.id] ?? gate.id}</span><b>{ratio(gate.value)}</b></div>)}
          </div>
        </article>
      </section>

      <section className="rw-panel cb-evidence">
        <header className="rw-panel-head"><div><span>OFFICIAL EVIDENCE</span><h3>交易所证据链</h3><p>只展示公开资料；不包含账户、个人笔记或私有价格历史。</p></div><LockKeyhole size={20} /></header>
        <div>{audit.sourceEvidence.map((source) => <a key={`${source.code}-${source.type}`} href={source.url} target="_blank" rel="noreferrer"><span>{source.code} · {source.type}</span><b>{source.title}</b><small>{source.date} · SHA-256 {source.sha256.slice(0, 12)}…</small><ExternalLink size={15} /></a>)}</div>
        <footer><LockKeyhole size={14} />个人研究仍默认私有；该页只读摘要可以分享，未公开策略与账户信息不会被带出。</footer>
      </section>
    </div>
  );
}
