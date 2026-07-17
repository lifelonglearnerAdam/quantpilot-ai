import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, HelpCircle, Sparkles, X } from 'lucide-react';

const tourSteps = [
  {
    target: 'mode-switcher',
    title: '先选择你看得懂的界面',
    detail: '新手模式会收起专业指标，只保留目标、收益、风险和简单结论。',
    simple: '就像手机的“简洁模式”：功能还在，只是先不全部摆出来。',
  },
  {
    target: 'first-backtest',
    title: '从一次真实历史回测开始',
    detail: '选择标的、固定规则和十年区间。系统从公开行情源取数据，不会生成一条好看的假曲线。',
    simple: '这里用真实历史价格算结果，但仍然只是假钱研究，不会下单。',
  },
  {
    target: 'result-explanation',
    title: '先找样本外分界线',
    detail: '图中虚线右侧是最后 30% 的样本外考试。研究参数不能根据右侧结果回头修改。',
    simple: '右边像考试卷：做题前不能先偷看答案。',
  },
  {
    target: 'benchmark-comparison',
    title: '必须和黄金及简单持有比较',
    detail: '复杂策略如果跑不过标的持有、黄金或现金，系统会直接显示差距，不调参掩盖。',
    simple: '方法再复杂，跑不过简单办法也要老实说。',
  },
  {
    target: 'strategy-health',
    title: '先体检，再看漂亮收益',
    detail: '体检会检查风险、稳定性、数据可信度、极端行情和过度拟合风险。',
    simple: '收益高不代表靠谱。这里专门负责找它可能骗人的地方。',
  },
  {
    target: 'execution-audit',
    title: '最后检查成交假设',
    detail: '手续费、滑点、信号延迟和执行日期都写入方法说明，避免回测偷偷用到当日收盘后的信息。',
    simple: '买卖不是免费的，而且今天看到的信号不能假装昨天就知道。',
  },
];

interface GuidedTourProps {
  open: boolean;
  onClose: () => void;
  onChooseDemo: () => void;
}

export default function GuidedTour({ open, onClose, onChooseDemo }: GuidedTourProps) {
  const [step, setStep] = useState(0);
  const [simple, setSimple] = useState(false);
  const current = tourSteps[step];

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setSimple(false);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const element = document.querySelector<HTMLElement>(`[data-tour="${current.target}"]`);
    element?.classList.add('starter-tour-target');
    element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return () => element?.classList.remove('starter-tour-target');
  }, [current.target, open]);

  const progress = useMemo(() => `${step + 1} / ${tourSteps.length}`, [step]);
  if (!open) return null;

  return (
    <aside className="starter-tour-card" role="dialog" aria-label="带我操作">
      <header><span><HelpCircle size={16} />带我操作 · {progress}</span><button onClick={onClose} aria-label="关闭引导"><X size={17} /></button></header>
      <div className="starter-tour-progress"><span style={{ width: `${((step + 1) / tourSteps.length) * 100}%` }} /></div>
      <h3>{current.title}</h3>
      <p>{simple ? current.simple : current.detail}</p>
      <div className="starter-tour-quick">
        <button onClick={() => setSimple(true)}>没听懂</button>
        <button onClick={() => setSimple(true)}>再简单一点</button>
        <button onClick={onChooseDemo}><Sparkles size={13} />帮我选固定参数</button>
      </div>
      <footer>
        <button disabled={step === 0} onClick={() => { setStep((value) => value - 1); setSimple(false); }}><ArrowLeft size={15} />上一步</button>
        {step === tourSteps.length - 1 ? (
          <button className="primary" onClick={onClose}><CheckCircle2 size={15} />我知道了</button>
        ) : (
          <button className="primary" onClick={() => { setStep((value) => value + 1); setSimple(false); }}>下一步<ArrowRight size={15} /></button>
        )}
      </footer>
    </aside>
  );
}
