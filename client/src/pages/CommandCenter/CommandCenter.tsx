import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  Cloud,
  Database,
  Globe2,
  Landmark,
  LoaderCircle,
  Network,
  Radar,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Users,
  WifiOff,
  Workflow,
} from 'lucide-react';
import { toast } from 'sonner';

import { useCloudSync } from '@client/src/hooks/use-cloud-sync';
import './command-center.css';

const modules = [
  { name: '全球情报', detail: '跨资产信息、来源和影响链', icon: Globe2, tone: 'cyan' },
  { name: 'AI 投资委员会', detail: '七类角色交叉质疑与证据审计', icon: BrainCircuit, tone: 'violet' },
  { name: '策略实验室', detail: '因子、策略身份证与防自欺验证', icon: Workflow, tone: 'green' },
  { name: '组合管理', detail: '多策略风险预算与动态资本配置', icon: CircleDollarSign, tone: 'amber' },
  { name: '风险指挥中心', detail: '压力情景、熔断与损益归因', icon: ShieldCheck, tone: 'red' },
  { name: '模拟与交易执行', detail: '数字孪生、成本和券商网关', icon: Activity, tone: 'blue' },
];

const intelligence = [
  { label: '全球风险偏好', value: '中性偏谨慎', note: '等待可信数据源接入', icon: Radar },
  { label: '组合风险预算', value: '35%', note: '当前为研究默认值', icon: ShieldCheck },
  { label: '策略失效警报', value: '1 项', note: '趋势策略回撤超阈值', icon: TrendingDown },
  { label: '极端情景损失', value: '待计算', note: '真实持仓接入后启用', icon: AlertTriangle },
];

const statusMeta = {
  connecting: { label: '正在连接云端', icon: LoaderCircle, className: 'connecting' },
  synced: { label: '所有设备已同步', icon: CheckCircle2, className: 'synced' },
  offline: { label: '离线 · 修改将排队', icon: WifiOff, className: 'offline' },
  conflict: { label: '检测到版本冲突', icon: AlertTriangle, className: 'conflict' },
  error: { label: '同步异常', icon: AlertTriangle, className: 'error' },
} as const;

export default function CommandCenter() {
  const cloud = useCloudSync();
  const preferences = cloud.documents['app-preferences:command-center']?.payload as {
    focusMarket?: string;
    riskBudget?: number;
    watchlist?: string;
  } | undefined;
  const researchNote = cloud.documents['research-notes:daily-thesis']?.payload as {
    text?: string;
  } | undefined;
  const [focusMarket, setFocusMarket] = useState('中国与全球科技');
  const [riskBudget, setRiskBudget] = useState(35);
  const [watchlist, setWatchlist] = useState('沪深300, 恒生科技, 黄金, 美债');
  const [thesis, setThesis] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (preferences) {
      setFocusMarket(preferences.focusMarket ?? '中国与全球科技');
      setRiskBudget(preferences.riskBudget ?? 35);
      setWatchlist(preferences.watchlist ?? '');
    }
  }, [preferences]);

  useEffect(() => {
    if (researchNote) setThesis(researchNote.text ?? '');
  }, [researchNote]);

  const status = statusMeta[cloud.status];
  const StatusIcon = status.icon;
  const maskedUser = cloud.session?.userId
    ? `${cloud.session.userId.slice(0, 7)}…${cloud.session.userId.slice(-4)}`
    : '认证中';
  const lastSync = useMemo(() => cloud.lastSyncAt
    ? new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(cloud.lastSyncAt))
    : '—', [cloud.lastSyncAt]);

  const saveWorkspace = async () => {
    setSaving(true);
    try {
      await Promise.all([
        cloud.saveDocument('app-preferences', 'command-center', { focusMarket, riskBudget, watchlist }, ['focusMarket', 'riskBudget', 'watchlist']),
        cloud.saveDocument('research-notes', 'daily-thesis', { text: thesis }, ['text']),
      ]);
      toast.success(navigator.onLine ? '已保存到云数据库' : '已加入离线同步队列');
    } catch {
      toast.error('保存失败；若为版本冲突，已载入云端最新版本');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="os-shell">
      <aside className="os-sidebar">
        <div className="os-brand">
          <span className="os-logo"><Landmark size={20} /></span>
          <div><strong>QuantPilot OS</strong><small>机构级投资决策系统</small></div>
        </div>
        <nav>
          <button className="active"><Network size={18} /><span>决策首页</span></button>
          {modules.map(({ name, icon: Icon }) => <button key={name}><Icon size={18} /><span>{name}</span></button>)}
        </nav>
        <div className="os-sidebar-foot">
          <div className="os-account"><Users size={16} /><div><span>当前账户</span><b>{maskedUser}</b></div></div>
          <small>每个用户的数据独立存储<br />关键操作写入审计日志</small>
        </div>
      </aside>

      <main className="os-main">
        <header className="os-topbar">
          <div><span className="os-kicker">INSTITUTIONAL DECISION DESK</span><h1>投资决策指挥中心</h1></div>
          <div className="os-sync-meta">
            <button className="os-refresh" onClick={cloud.refresh} aria-label="立即同步"><RefreshCw size={16} /></button>
            <div className={`os-sync-pill ${status.className}`}><StatusIcon size={15} className={cloud.status === 'connecting' ? 'spin' : ''} /><span>{status.label}</span></div>
          </div>
        </header>

        <section className="os-answer-grid">
          <article className="os-question lead"><span>今天全球市场发生了什么？</span><strong>情报接入底座已就绪</strong><p>下一阶段将连接合法公开数据源，并为每条信息记录来源、时点、可信度和失效时间。</p><button>进入全球情报 <ChevronRight size={15} /></button></article>
          <article className="os-question"><span>哪些机会值得进一步研究？</span><strong>3 个研究方向</strong><p>政策周期、AI 产业链、黄金与实际利率</p></article>
          <article className="os-question"><span>当前组合承担什么风险？</span><strong>{riskBudget}% 风险预算</strong><p>等待真实持仓后执行穿透式暴露分析</p></article>
          <article className="os-question"><span>哪些策略开始失效？</span><strong className="danger">趋势策略需复核</strong><p>最大回撤超过研究阈值</p></article>
          <article className="os-question"><span>极端事件可能亏损多少？</span><strong>危机引擎待持仓</strong><p>不会用虚构数字代替真实压力测试</p></article>
        </section>

        <section className="os-metric-grid">
          {intelligence.map(({ label, value, note, icon: Icon }) => <article key={label}><div><span>{label}</span><Icon size={17} /></div><strong>{label === '组合风险预算' ? `${riskBudget}%` : value}</strong><small>{note}</small></article>)}
        </section>

        <section className="os-content-grid">
          <article className="os-panel os-modules-panel">
            <div className="os-panel-head"><div><span className="os-kicker">CORE CAPABILITIES</span><h2>六大核心区域</h2></div><span className="os-phase">阶段 1 / 8</span></div>
            <div className="os-module-grid">{modules.map(({ name, detail, icon: Icon, tone }) => <button key={name} className={`os-module ${tone}`}><span><Icon size={19} /></span><div><b>{name}</b><small>{detail}</small></div><ChevronRight size={15} /></button>)}</div>
          </article>

          <article className="os-panel os-sync-panel">
            <div className="os-panel-head"><div><span className="os-kicker">TRUE CLOUD SYNC</span><h2>真正同步状态</h2></div><Cloud size={20} /></div>
            <div className="os-sync-facts">
              <div><Database size={17} /><span>云数据库</span><b>{cloud.session ? '已连接' : '连接中'}</b></div>
              <div><Users size={17} /><span>用户隔离</span><b>{cloud.session?.workspace.role ?? '验证中'}</b></div>
              <div><RefreshCw size={17} /><span>增量游标</span><b>#{cloud.cursor}</b></div>
              <div><Workflow size={17} /><span>离线队列</span><b>{cloud.pendingCount} 项</b></div>
            </div>
            <div className="os-version-line"><span>最后同步</span><b>{lastSync}</b></div>
            {cloud.conflict && <div className="os-conflict"><AlertTriangle size={16} /><span>版本冲突已阻止覆盖，当前显示云端 v{cloud.conflict.version}</span></div>}
          </article>
        </section>

        <section className="os-content-grid lower">
          <article className="os-panel os-settings-panel">
            <div className="os-panel-head"><div><span className="os-kicker">SHARED WORKSPACE</span><h2>跨设备研究设置</h2></div><Sparkles size={20} /></div>
            <div className="os-fields">
              <label><span>重点市场</span><input value={focusMarket} onChange={(event) => setFocusMarket(event.target.value)} /></label>
              <label><span>组合风险预算</span><div className="os-range-row"><input type="range" min="5" max="80" value={riskBudget} onChange={(event) => setRiskBudget(Number(event.target.value))} /><b>{riskBudget}%</b></div></label>
              <label><span>跨资产观察清单</span><input value={watchlist} onChange={(event) => setWatchlist(event.target.value)} /></label>
            </div>
          </article>

          <article className="os-panel os-note-panel">
            <div className="os-panel-head"><div><span className="os-kicker">RESEARCH MEMORY</span><h2>今日投资假设</h2></div><BrainCircuit size={20} /></div>
            <textarea value={thesis} onChange={(event) => setThesis(event.target.value)} placeholder="记录假设、支持证据、反对证据、失效条件与退出规则…" />
            <button className="os-save" disabled={saving} onClick={saveWorkspace}>{saving ? <LoaderCircle className="spin" size={17} /> : <Save size={17} />}保存到云数据库</button>
          </article>
        </section>

        <footer><ShieldCheck size={14} /> 当前阶段不连接真实资金；任何实盘必须经过样本外验证、数字孪生、小额限额和人工总开关。</footer>
      </main>
    </div>
  );
}
