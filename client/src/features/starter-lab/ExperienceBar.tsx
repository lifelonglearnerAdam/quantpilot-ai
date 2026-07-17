import { BarChart3, BookOpenCheck, GraduationCap, HelpCircle, LockKeyhole, Settings2, Sparkles } from 'lucide-react';

import type { ExperienceMode } from './types';

const modes: Array<{
  value: ExperienceMode;
  label: string;
  detail: string;
  icon: typeof GraduationCap;
}> = [
  { value: 'beginner', label: '新手模式', detail: '只看目标、收益、风险和白话结论', icon: GraduationCap },
  { value: 'advanced', label: '进阶模式', detail: '增加策略参数、组合配置和详细图表', icon: BarChart3 },
  { value: 'professional', label: '专业模式', detail: '开放完整数据、算法研究和同步细节', icon: Settings2 },
];

interface ExperienceBarProps {
  mode: ExperienceMode;
  saving: boolean;
  onModeChange: (mode: ExperienceMode) => void;
  onOpenWizard: () => void;
  onStartGuide: () => void;
}

export default function ExperienceBar({
  mode,
  saving,
  onModeChange,
  onOpenWizard,
  onStartGuide,
}: ExperienceBarProps) {
  return (
    <section className="starter-experience-bar" data-tour="mode-switcher">
      <div className="starter-mode-heading">
        <span><Sparkles size={15} />按你的熟悉程度显示</span>
        <small>随时切换，研究数据不会丢失</small>
        <b className="starter-inline-privacy"><LockKeyhole size={12} />个人研究默认私有</b>
      </div>
      <div className="starter-mode-options" role="group" aria-label="使用模式">
        {modes.map(({ value, label, detail, icon: Icon }) => (
          <button
            key={value}
            className={mode === value ? 'active' : ''}
            disabled={saving}
            onClick={() => onModeChange(value)}
            title={detail}
          >
            <Icon size={16} />
            <span><b>{label}</b><small>{detail}</small></span>
          </button>
        ))}
      </div>
      <div className="starter-help-actions">
        <button onClick={onOpenWizard}><BookOpenCheck size={15} />重新设置目标</button>
        <button className="guide" onClick={onStartGuide}><HelpCircle size={15} />带我操作</button>
      </div>
    </section>
  );
}
