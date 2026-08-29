import { useEffect, useState } from 'react';
import {
  Activity,
  BrainCircuit,
  ClipboardCheck,
  FlaskConical,
  Globe2,
  GraduationCap,
  LayoutDashboard,
  RefreshCw,
  ShieldAlert,
  WalletCards,
} from 'lucide-react';

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@client/src/components/ui/command';
import type { WorkspaceSection } from '@client/src/features/research-workspace/ResearchWorkspace';

const sections: Array<{
  section: WorkspaceSection;
  label: string;
  hint: string;
  icon: typeof Globe2;
}> = [
  { section: 'dashboard', label: '研究总览 / 指挥台', hint: '1', icon: LayoutDashboard },
  { section: 'market', label: '全球情报', hint: '2', icon: Globe2 },
  { section: 'committee', label: '投资委员会', hint: '3', icon: BrainCircuit },
  { section: 'research', label: '策略实验室', hint: '4', icon: FlaskConical },
  { section: 'etf-audit', label: 'ETF 轮动验收', hint: '5', icon: ClipboardCheck },
  { section: 'cross-border', label: '跨境 ETF 研究', hint: '6', icon: Globe2 },
  { section: 'portfolio', label: '组合管理', hint: '7', icon: WalletCards },
  { section: 'risk', label: '风险中心', hint: '8', icon: ShieldAlert },
  { section: 'execution', label: '虚拟交易台 / 模拟执行', hint: '9', icon: Activity },
  { section: 'learn', label: '教学练习', hint: '0', icon: GraduationCap },
];

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onNavigate: (section: WorkspaceSection) => void;
  onRefreshOverview: () => void;
  onRefreshIntelligence: () => void;
  onRunBacktest: () => void;
}

export default function CommandPalette({
  open,
  onOpenChange,
  onNavigate,
  onRefreshOverview,
  onRefreshIntelligence,
  onRunBacktest,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const run = (action: () => void) => {
    action();
    onOpenChange(false);
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="终端命令面板"
      description="跳转模块、刷新公开行情或运行回测"
      className="tm-palette"
    >
      <CommandInput
        placeholder="搜索模块、刷新或运行回测…"
        value={query}
        onValueChange={setQuery}
      />
      <CommandList>
        <CommandEmpty>没有匹配的命令</CommandEmpty>
        <CommandGroup heading="导航">
          {sections.map(({ section, label, hint, icon: Icon }) => (
            <CommandItem
              key={section}
              value={`${label} ${section}`}
              onSelect={() => run(() => onNavigate(section))}
            >
              <Icon size={15} />
              <span>{label}</span>
              <span className="ml-auto text-[10px] text-muted-foreground terminal-mono">{hint}</span>
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="操作">
          <CommandItem value="刷新行情 overview" onSelect={() => run(onRefreshOverview)}>
            <RefreshCw size={15} />
            <span>强制刷新公开日线概览</span>
          </CommandItem>
          <CommandItem value="刷新情报 intelligence" onSelect={() => run(onRefreshIntelligence)}>
            <Globe2 size={15} />
            <span>强制刷新全球情报流</span>
          </CommandItem>
          <CommandItem value="运行回测 research" onSelect={() => run(onRunBacktest)}>
            <FlaskConical size={15} />
            <span>运行当前策略真实回测</span>
          </CommandItem>
          <CommandItem value="虚拟交易台 paper execution" onSelect={() => run(() => onNavigate('execution'))}>
            <Activity size={15} />
            <span>打开虚拟交易台</span>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}

export const paletteSectionHotkeys: Record<string, WorkspaceSection> = {
  '1': 'dashboard',
  '2': 'market',
  '3': 'committee',
  '4': 'research',
  '5': 'etf-audit',
  '6': 'cross-border',
  '7': 'portfolio',
  '8': 'risk',
  '9': 'execution',
  '0': 'learn',
};
