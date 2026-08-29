import type { BacktestResult } from '@shared/market-research.interface';

export interface SignalQualityCard {
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  title: string;
  bullets: string[];
  summary: string;
}

function gradeOf(score: number): SignalQualityCard['grade'] {
  if (score >= 85) return 'A';
  if (score >= 70) return 'B';
  if (score >= 55) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

export function buildSignalQualityCard(result: BacktestResult): SignalQualityCard {
  const nested = result.nestedValidation?.overallScore ?? 0;
  const wf = result.walkForward?.passRatePercent ?? 0;
  const purged = result.purgedValidation?.passRatePercent ?? 0;
  const icMean = result.factorAnalysis?.icMetrics?.length
    ? result.factorAnalysis.icMetrics.reduce((sum, item) => sum + Math.abs(item.icMean), 0) / result.factorAnalysis.icMetrics.length
    : 0;
  const regimePenalty = result.marketRegime?.label === 'risk_off' || result.marketRegime?.label === 'high_vol_chop' ? 8 : 0;
  const score = Math.max(0, Math.min(100, Math.round(
    nested * 0.55
    + wf * 0.2
    + purged * 0.15
    + Math.min(15, Math.abs(icMean) * 200)
    - regimePenalty,
  )));
  const grade = gradeOf(score);
  const bullets = [
    `嵌套验证 ${result.nestedValidation?.overallScore ?? '—'}/${result.nestedValidation?.grade ?? '—'}`,
    `Walk-forward 通过率 ${wf.toFixed(0)}%`,
    `净化验证通过率 ${purged.toFixed(0)}%`,
    `平均 |IC| ${icMean.toFixed(3)}`,
    `市场状态：${result.marketRegime?.title ?? '—'}`,
  ];
  const title = grade === 'A' || grade === 'B'
    ? '信号质量偏稳，仍只允许模拟'
    : grade === 'C'
      ? '信号质量中等，继续研究'
      : '信号质量偏弱，优先否决部署';
  return {
    score,
    grade,
    title,
    bullets,
    summary: `信号质量 ${score}/100（${grade}）· ${title}`,
  };
}
