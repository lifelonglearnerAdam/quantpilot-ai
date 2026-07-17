export type ExperienceMode = 'beginner' | 'advanced' | 'professional';

export type ResearchMarket = 'cn' | 'hk' | 'us' | 'global';
export type InvestmentPriority = 'protect' | 'balanced' | 'growth';
export type HoldingHorizon = 'months' | 'years' | 'long-term';

export interface OnboardingAnswers {
  market: ResearchMarket;
  virtualCapital: number;
  priority: InvestmentPriority;
  horizon: HoldingHorizon;
  maxDrawdown: number;
}

export interface ExperienceProfile {
  mode: ExperienceMode;
  onboardingCompleted: boolean;
  answers: OnboardingAnswers;
  lastSimulationAt: string | null;
  updatedAt: string;
}

export interface SandboxSettings {
  virtualOnly: true;
  virtualCapital: number;
  maxSingleTradePct: number;
  maxDailyLossPct: number;
  emergencyPaused: boolean;
  realTradingEnabled: false;
  updatedAt: string;
}

export interface SimulationPoint {
  period: number;
  label: string;
  strategyValue: number;
  benchmarkValue: number;
}

export interface HealthItem {
  label: string;
  rating: string;
  tone: 'good' | 'watch' | 'risk' | 'neutral';
  detail: string;
}

export interface TeachingSimulationResult {
  title: string;
  marketLabel: string;
  totalReturn: number;
  benchmarkReturn: number;
  maxDrawdown: number;
  recoveryMonths: number | null;
  annualVolatility: number;
  sharpe: number;
  finalValue: number;
  worstValue: number;
  points: SimulationPoint[];
  health: HealthItem[];
  supportReasons: string[];
  challengeReasons: string[];
  conclusion: string;
}

export const defaultAnswers: OnboardingAnswers = {
  market: 'cn',
  virtualCapital: 100_000,
  priority: 'balanced',
  horizon: 'years',
  maxDrawdown: 15,
};

export const defaultExperienceProfile: ExperienceProfile = {
  mode: 'beginner',
  onboardingCompleted: false,
  answers: defaultAnswers,
  lastSimulationAt: null,
  updatedAt: new Date(0).toISOString(),
};

export const defaultSandboxSettings: SandboxSettings = {
  virtualOnly: true,
  virtualCapital: 100_000,
  maxSingleTradePct: 10,
  maxDailyLossPct: 3,
  emergencyPaused: false,
  realTradingEnabled: false,
  updatedAt: new Date(0).toISOString(),
};

export const marketLabels: Record<ResearchMarket, string> = {
  cn: '中国股票（沪深300教学基准）',
  hk: '港股（恒生指数教学基准）',
  us: '美股（标普500教学基准）',
  global: '全球多资产教学组合',
};

export const priorityLabels: Record<InvestmentPriority, string> = {
  protect: '更怕亏损',
  balanced: '收益风险平衡',
  growth: '更看重收益',
};

export const horizonLabels: Record<HoldingHorizon, string> = {
  months: '3—12 个月',
  years: '1—3 年',
  'long-term': '3 年以上',
};
