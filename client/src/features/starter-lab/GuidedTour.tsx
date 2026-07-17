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
    title: '从一次教学模拟开始',
    detail: '系统会根据五个简单答案生成演示参数，并跑一段透明的合成数据。',
    simple: '先用假钱练习。这里不会连接银行卡，也不会下真实订单。',
  },
  {
    target: 'result-explanation',
    title: '同一个结果有三种说法',
    detail: '一句话适合快速判断，小白解释换算成真实金额，专业数据保留完整指标。',
    simple: '看不懂 Sharpe 没关系，先看“10 万元最难受时可能剩多少”。',
  },
  {
    target: 'risk-translator',
    title: '把百分比翻译成钱',
    detail: '移动资金滑块，就能看到同样的回撤对 1 万、10 万或 100 万意味着什么。',
    simple: '回撤就是“曾经从高点往下掉了多少”，不等于最后一定亏这么多。',
  },
  {
    target: 'strategy-health',
    title: '先体检，再看漂亮收益',
    detail: '体检会检查风险、稳定性、数据可信度、极端行情和过度拟合风险。',
    simple: '收益高不代表靠谱。这里专门负责找它可能骗人的地方。',
  },
  {
    target: 'safety-sandbox',
    title: '默认只允许虚拟资金',
    detail: '真实交易永久默认关闭，暂停按钮、单笔上限和单日亏损线始终可见。',
    simple: '现在所有钱都是演示数字。点“立即暂停”也只会暂停模拟。',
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
        <button onClick={onChooseDemo}><Sparkles size={13} />帮我选演示参数</button>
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
