import type { BacktestRequest, BacktestResult } from '@shared/market-research.interface';

export interface ResearchExperimentCard {
  id: string;
  savedAt: string;
  runId: string;
  symbol: string;
  strategyId: string;
  strategyName: string;
  startDate: string;
  endDate: string;
  oosCagrPercent: number;
  oosMaxDrawdownPercent: number;
  oosSharpe: number;
  walkForwardPassRatePercent: number;
  nestedScore: number;
  nestedGrade: string;
  verdictLevel: 'observe' | 'insufficient' | 'reject';
  verdictTitle: string;
  request: BacktestRequest;
}

const STORAGE_KEY = 'quantpilot-research-experiments-v1';
const MAX_ITEMS = 20;

export function loadExperiments(): ResearchExperimentCard[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ResearchExperimentCard[];
    return Array.isArray(parsed) ? parsed.slice(0, MAX_ITEMS) : [];
  } catch {
    return [];
  }
}

export function saveExperiment(result: BacktestResult): ResearchExperimentCard[] {
  const card: ResearchExperimentCard = {
    id: crypto.randomUUID(),
    savedAt: new Date().toISOString(),
    runId: result.runId,
    symbol: result.asset.symbol,
    strategyId: result.strategy.id,
    strategyName: result.strategy.name,
    startDate: result.data.actualStartDate,
    endDate: result.data.actualEndDate,
    oosCagrPercent: result.metrics.outOfSample.cagrPercent,
    oosMaxDrawdownPercent: result.metrics.outOfSample.maxDrawdownPercent,
    oosSharpe: result.metrics.outOfSample.sharpe,
    walkForwardPassRatePercent: result.walkForward?.passRatePercent ?? 0,
    nestedScore: result.nestedValidation?.overallScore ?? 0,
    nestedGrade: result.nestedValidation?.grade ?? 'F',
    verdictLevel: result.verdict.level,
    verdictTitle: result.verdict.title,
    request: result.request,
  };
  const next = [card, ...loadExperiments().filter((item) => item.runId !== card.runId)].slice(0, MAX_ITEMS);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function removeExperiment(id: string): ResearchExperimentCard[] {
  const next = loadExperiments().filter((item) => item.id !== id);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function clearExperiments(): ResearchExperimentCard[] {
  localStorage.removeItem(STORAGE_KEY);
  return [];
}
