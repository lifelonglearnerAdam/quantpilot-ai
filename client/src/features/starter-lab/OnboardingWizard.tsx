import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleDollarSign,
  Clock3,
  Globe2,
  LoaderCircle,
  ShieldAlert,
  Sparkles,
  Target,
  X,
} from 'lucide-react';

import type { OnboardingAnswers } from './types';
import {
  defaultAnswers,
  horizonLabels,
  marketLabels,
  priorityLabels,
} from './types';
import { formatCurrency } from './simulation';

interface OnboardingWizardProps {
  open: boolean;
  initialAnswers?: OnboardingAnswers;
  saving: boolean;
  onClose: () => void;
  onComplete: (answers: OnboardingAnswers) => Promise<void>;
}

const steps = [
  { title: '你想优先研究什么市场？', hint: '偏好会同步；第一批真实回测先开放中国宽基与黄金。', icon: Globe2 },
  { title: '准备模拟多少资金？', hint: '只影响金额展示，不会连接或扣除真实资金。', icon: CircleDollarSign },
  { title: '你更在意什么？', hint: '没有正确答案，只用于选择更合适的教学风险。', icon: Target },
  { title: '预计持有多久？', hint: '持有时间会影响演示长度和波动感受。', icon: Clock3 },
  { title: '能接受暂时下跌多少？', hint: '例如 20% 表示 10 万元可能暂时只剩 8 万元。', icon: ShieldAlert },
  { title: '确认你的研究方案', hint: '系统将保存偏好，并运行第一轮真实历史回测。', icon: Sparkles },
];

export default function OnboardingWizard({
  open,
  initialAnswers = defaultAnswers,
  saving,
  onClose,
  onComplete,
}: OnboardingWizardProps) {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<OnboardingAnswers>(initialAnswers);

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setAnswers(initialAnswers);
  }, [initialAnswers, open]);

  if (!open) return null;
  const StepIcon = steps[step].icon;

  const update = <K extends keyof OnboardingAnswers>(key: K, value: OnboardingAnswers[K]) => {
    setAnswers((current) => ({ ...current, [key]: value }));
  };

  return (
    <div className="starter-modal-backdrop" role="presentation">
      <section className="starter-wizard" role="dialog" aria-modal="true" aria-labelledby="starter-wizard-title">
        <header>
          <div className="starter-wizard-brand"><Sparkles size={16} /><span>QuantPilot 零基础向导</span></div>
          <button className="starter-icon-button" onClick={onClose} aria-label="关闭向导"><X size={18} /></button>
        </header>

        <div className="starter-progress" aria-label={`第 ${step + 1} 步，共 ${steps.length} 步`}>
          {steps.map((item, index) => <span key={item.title} className={index <= step ? 'active' : ''} />)}
        </div>

        <div className="starter-wizard-question">
          <span className="starter-question-icon"><StepIcon size={22} /></span>
          <div><small>第 {step + 1} / {steps.length} 步</small><h2 id="starter-wizard-title">{steps[step].title}</h2><p>{steps[step].hint}</p></div>
        </div>

        <div className="starter-wizard-options">
          {step === 0 && (Object.entries(marketLabels) as Array<[OnboardingAnswers['market'], string]>).map(([value, label]) => (
            <button key={value} className={answers.market === value ? 'selected' : ''} onClick={() => update('market', value)}><span>{label}</span>{answers.market === value && <Check size={17} />}</button>
          ))}
          {step === 1 && [10_000, 100_000, 500_000, 1_000_000].map((value) => (
            <button key={value} className={answers.virtualCapital === value ? 'selected' : ''} onClick={() => update('virtualCapital', value)}><span>{formatCurrency(value)}</span>{answers.virtualCapital === value && <Check size={17} />}</button>
          ))}
          {step === 2 && (Object.entries(priorityLabels) as Array<[OnboardingAnswers['priority'], string]>).map(([value, label]) => (
            <button key={value} className={answers.priority === value ? 'selected' : ''} onClick={() => update('priority', value)}><span>{label}</span>{answers.priority === value && <Check size={17} />}</button>
          ))}
          {step === 3 && (Object.entries(horizonLabels) as Array<[OnboardingAnswers['horizon'], string]>).map(([value, label]) => (
            <button key={value} className={answers.horizon === value ? 'selected' : ''} onClick={() => update('horizon', value)}><span>{label}</span>{answers.horizon === value && <Check size={17} />}</button>
          ))}
          {step === 4 && [5, 10, 15, 20, 30].map((value) => (
            <button key={value} className={answers.maxDrawdown === value ? 'selected' : ''} onClick={() => update('maxDrawdown', value)}><span>最多暂时下跌 {value}%</span><small>{formatCurrency(answers.virtualCapital)} → {formatCurrency(answers.virtualCapital * (1 - value / 100))}</small>{answers.maxDrawdown === value && <Check size={17} />}</button>
          ))}
          {step === 5 && (
            <div className="starter-plan-summary">
              <div><span>教学市场</span><b>{marketLabels[answers.market]}</b></div>
              <div><span>虚拟资金</span><b>{formatCurrency(answers.virtualCapital)}</b></div>
              <div><span>主要偏好</span><b>{priorityLabels[answers.priority]}</b></div>
              <div><span>持有时间</span><b>{horizonLabels[answers.horizon]}</b></div>
              <div><span>最大承受下跌</span><b>{answers.maxDrawdown}%</b></div>
              <p><ShieldAlert size={15} />这是研究模板，不是投资推荐；若所选海外市场尚未接入，会先用沪深300完成真实回测流程并明确标注。</p>
            </div>
          )}
        </div>

        <footer>
          <button className="secondary" disabled={step === 0 || saving} onClick={() => setStep((current) => current - 1)}><ArrowLeft size={16} />上一步</button>
          {step < steps.length - 1 ? (
            <button className="primary" onClick={() => setStep((current) => current + 1)}>下一步<ArrowRight size={16} /></button>
          ) : (
            <button className="primary" disabled={saving} onClick={() => onComplete(answers)}>{saving ? <LoaderCircle size={16} className="spin" /> : <Sparkles size={16} />}保存并运行真实回测</button>
          )}
        </footer>
      </section>
    </div>
  );
}
