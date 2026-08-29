import type { BacktestResult } from '@shared/market-research.interface';

import { loadExperiments, type ResearchExperimentCard } from './experiment-registry';
import { buildSignalQualityCard } from './signal-quality';

export interface ResearchStatusSnapshot {
  generatedAt: string;
  hasResult: boolean;
  symbol: string | null;
  strategyName: string | null;
  verdictLevel: 'observe' | 'insufficient' | 'reject' | null;
  readinessScore: number | null;
  readinessGrade: string | null;
  readyForSimulationOnly: boolean;
  signalScore: number | null;
  signalGrade: string | null;
  walkForwardPassRatePercent: number | null;
  nestedScore: number | null;
  latestExperiment: ResearchExperimentCard | null;
  experimentCount: number;
  summary: string;
}

export function buildResearchStatusSnapshot(result: BacktestResult | null): ResearchStatusSnapshot {
  const experiments = loadExperiments();
  const latestExperiment = experiments[0] ?? null;
  if (!result) {
    return {
      generatedAt: new Date().toISOString(),
      hasResult: false,
      symbol: latestExperiment?.symbol ?? null,
      strategyName: latestExperiment?.strategyName ?? null,
      verdictLevel: latestExperiment?.verdictLevel ?? null,
      readinessScore: null,
      readinessGrade: null,
      readyForSimulationOnly: false,
      signalScore: null,
      signalGrade: null,
      walkForwardPassRatePercent: latestExperiment?.walkForwardPassRatePercent ?? null,
      nestedScore: latestExperiment?.nestedScore ?? null,
      latestExperiment,
      experimentCount: experiments.length,
      summary: latestExperiment
        ? `尚无当前回测；最近实验 ${latestExperiment.symbol} / ${latestExperiment.strategyName}`
        : '尚无回测结果与实验登记',
    };
  }

  const signal = buildSignalQualityCard(result);
  const readiness = result.researchReadiness;
  return {
    generatedAt: new Date().toISOString(),
    hasResult: true,
    symbol: result.asset.symbol,
    strategyName: result.strategy.name,
    verdictLevel: result.verdict.level,
    readinessScore: readiness?.score ?? null,
    readinessGrade: readiness?.grade ?? null,
    readyForSimulationOnly: readiness?.readyForSimulationOnly ?? false,
    signalScore: signal.score,
    signalGrade: signal.grade,
    walkForwardPassRatePercent: result.walkForward?.passRatePercent ?? null,
    nestedScore: result.nestedValidation?.overallScore ?? null,
    latestExperiment,
    experimentCount: experiments.length,
    summary: readiness
      ? `${readiness.summary} · 信号 ${signal.score}/${signal.grade}`
      : signal.summary,
  };
}
