import type {
  BacktestResult,
  DrawdownContribution,
  MarketRegimeSnapshot,
  NestedValidationScorecard,
  PerformanceAttribution,
  PurgedValidationReport,
  RegimeConditionalReport,
  ResearchReadinessGate,
  RiskAnalytics,
  WalkForwardReport,
} from '@shared/market-research.interface';

interface InstitutionalAnalyticsPanelProps {
  risk: RiskAnalytics;
  walkForward: WalkForwardReport;
  regime: MarketRegimeSnapshot;
  purgedValidation?: PurgedValidationReport | null;
  attribution?: PerformanceAttribution | null;
  nestedValidation?: NestedValidationScorecard | null;
  regimeConditional?: RegimeConditionalReport | null;
  drawdownContribution?: DrawdownContribution | null;
  researchReadiness?: ResearchReadinessGate | null;
}

function tone(value: number) {
  return value > 0 ? 'positive' : value < 0 ? 'negative' : 'neutral';
}

function signed(value: number) {
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
}

export default function InstitutionalAnalyticsPanel({
  risk,
  walkForward,
  regime,
  purgedValidation = null,
  attribution = null,
  nestedValidation = null,
  regimeConditional = null,
  drawdownContribution = null,
  researchReadiness = null,
}: InstitutionalAnalyticsPanelProps) {
  return (
    <section className="rw-panel" data-tour="institutional-analytics">
      <header className="rw-panel-head">
        <div>
          <span>INSTITUTIONAL LAYER</span>
          <h3>机构级风险 · 验证 · 归因 · 就绪门禁</h3>
          <p>这些指标用于否决漂亮曲线，不用于自动下单。</p>
        </div>
      </header>

      <div className="rw-metric-grid" style={{ marginTop: 12 }}>
        <article className="rw-metric">
          <span>95% 历史 VaR / 日</span>
          <strong className="negative">{risk.historicalVar95Percent.toFixed(2)}%</strong>
          <small>范围 {risk.scope === 'out_of_sample' ? '样本外' : '全样本'}</small>
        </article>
        <article className="rw-metric">
          <span>95% CVaR / 日</span>
          <strong className="negative">{risk.historicalCvar95Percent.toFixed(2)}%</strong>
          <small>尾部平均损失</small>
        </article>
        <article className="rw-metric">
          <span>Sortino</span>
          <strong className={tone(risk.sortino)}>{risk.sortino.toFixed(2)}</strong>
          <small>只惩罚下行波动</small>
        </article>
        <article className="rw-metric">
          <span>β / 相关</span>
          <strong>
            {risk.betaToAsset === null ? '—' : risk.betaToAsset.toFixed(2)}
            <small style={{ display: 'inline', marginLeft: 6 }}>
              {risk.correlationToAsset === null ? '' : `ρ ${risk.correlationToAsset.toFixed(2)}`}
            </small>
          </strong>
          <small>相对标的持有</small>
        </article>
        <article className="rw-metric">
          <span>滚动 Sharpe</span>
          <strong>
            {risk.rollingSharpe63 === null ? '—' : risk.rollingSharpe63.toFixed(2)}
            <small style={{ display: 'inline', marginLeft: 6 }}>
              / {risk.rollingSharpe252 === null ? '—' : risk.rollingSharpe252.toFixed(2)}
            </small>
          </strong>
          <small>63 日 / 252 日</small>
        </article>
        <article className="rw-metric">
          <span>水下时间 / 溃疡</span>
          <strong className="negative">{risk.timeUnderWaterPercent.toFixed(1)}%</strong>
          <small>Ulcer {risk.ulcerIndex.toFixed(2)} · 均水下 {risk.averageUnderWaterDays} 日</small>
        </article>
        <article className="rw-metric">
          <span>Walk-forward 通过率</span>
          <strong className={tone(walkForward.passRatePercent - 50)}>{walkForward.passRatePercent.toFixed(0)}%</strong>
          <small>{walkForward.foldCount} 窗 · 最差 {signed(walkForward.worstFoldCagrPercent)}</small>
        </article>
        <article className="rw-metric">
          <span>净化验证通过率</span>
          <strong className={tone((purgedValidation?.passRatePercent ?? 0) - 50)}>
            {purgedValidation ? `${purgedValidation.passRatePercent.toFixed(0)}%` : '—'}
          </strong>
          <small>
            {purgedValidation
              ? `${purgedValidation.foldCount} 窗 · purge ${purgedValidation.purgeDays}/embargo ${purgedValidation.embargoDays}`
              : '未生成'}
          </small>
        </article>
        <article className="rw-metric">
          <span>市场状态</span>
          <strong style={{ fontSize: 15 }}>{regime.title}</strong>
          <small>置信 {regime.confidencePercent}% · {regime.asOf}</small>
        </article>
        {risk.monteCarlo && (
          <>
            <article className="rw-metric">
              <span>MC 中位终值</span>
              <strong>{risk.monteCarlo.medianEndingMultiple.toFixed(3)}x</strong>
              <small>{risk.monteCarlo.paths} 路径 · {risk.monteCarlo.horizonDays} 日</small>
            </article>
            <article className="rw-metric">
              <span>MC P5 / P95</span>
              <strong>
                {risk.monteCarlo.p5EndingMultiple.toFixed(3)}x
                <small style={{ display: 'inline', marginLeft: 6 }}>{risk.monteCarlo.p95EndingMultiple.toFixed(3)}x</small>
              </strong>
              <small>种子 {risk.monteCarlo.seed}</small>
            </article>
            <article className="rw-metric">
              <span>MC 亏损概率</span>
              <strong className="negative">{risk.monteCarlo.probabilityOfLossPercent.toFixed(1)}%</strong>
              <small>回撤&gt;20% {risk.monteCarlo.probabilityMaxDrawdownOver20Percent.toFixed(1)}%</small>
            </article>
            <article className="rw-metric">
              <span>MC 期望最大回撤</span>
              <strong className="negative">-{risk.monteCarlo.expectedMaxDrawdownPercent.toFixed(2)}%</strong>
              <small>历史收益 bootstrap，非预测</small>
            </article>
          </>
        )}
        {risk.confidence?.map((item) => (
          <article className="rw-metric" key={item.metric}>
            <span>{item.metric === 'cagr' ? 'CAGR 95% CI' : 'Sharpe 95% CI'}</span>
            <strong>
              [{item.lower95.toFixed(2)}, {item.upper95.toFixed(2)}]
            </strong>
            <small>点估计 {item.pointEstimate.toFixed(2)} · {item.samples} 次块 bootstrap</small>
          </article>
        ))}
        {nestedValidation && (
          <article className="rw-metric">
            <span>嵌套验证评分</span>
            <strong>{nestedValidation.overallScore}/100 · {nestedValidation.grade}</strong>
            <small>{nestedValidation.antiOverfitPassCount}/{nestedValidation.antiOverfitTotal} 门禁通过</small>
          </article>
        )}
        {attribution && (
          <>
            <article className="rw-metric">
              <span>市场暴露贡献</span>
              <strong className={tone(attribution.marketContributionPercent)}>{signed(attribution.marketContributionPercent)}</strong>
              <small>平均仓位 {attribution.averageInvestedPercent}%</small>
            </article>
            <article className="rw-metric">
              <span>择时/主动贡献</span>
              <strong className={tone(attribution.timingContributionPercent)}>{signed(attribution.timingContributionPercent)}</strong>
              <small>成本拖累 {signed(attribution.costDragPercent)}</small>
            </article>
          </>
        )}
        {drawdownContribution && (
          <article className="rw-metric">
            <span>回撤贡献</span>
            <strong className="negative">-{drawdownContribution.strategyDrawdownPercent.toFixed(2)}%</strong>
            <small>
              市场 {drawdownContribution.marketDrawdownPercent.toFixed(1)}% · 主动 {drawdownContribution.activeResidualPercent.toFixed(1)}%
            </small>
          </article>
        )}
        {researchReadiness && (
          <article className="rw-metric">
            <span>研究就绪</span>
            <strong className={researchReadiness.readyForSimulationOnly ? 'positive' : 'negative'}>
              {researchReadiness.score}/100 · {researchReadiness.grade}
            </strong>
            <small>{researchReadiness.readyForSimulationOnly ? '仅模拟可继续' : '不建议升级'}</small>
          </article>
        )}
      </div>

      <div className="rw-two-col" style={{ marginTop: 12 }}>
        <article className="rw-panel" style={{ boxShadow: 'none' }}>
          <header className="rw-panel-head">
            <div>
              <span>WALK-FORWARD FOLDS</span>
              <h3>扩展训练窗考试</h3>
              <p>{walkForward.summary}</p>
            </div>
          </header>
          {walkForward.folds.length === 0 ? (
            <p style={{ color: '#888', fontSize: 12 }}>样本不足以切出完整测试窗。</p>
          ) : (
            <div className="rw-table-wrap">
              <table className="rw-table">
                <thead>
                  <tr>
                    <th>窗</th>
                    <th>测试区间</th>
                    <th>年化</th>
                    <th>回撤</th>
                    <th>Sharpe</th>
                    <th>vs 标的</th>
                    <th>结果</th>
                  </tr>
                </thead>
                <tbody>
                  {walkForward.folds.map((fold) => (
                    <tr key={fold.fold}>
                      <td>#{fold.fold}</td>
                      <td>{fold.testStart} → {fold.testEnd}</td>
                      <td className={tone(fold.testCagrPercent)}>{signed(fold.testCagrPercent)}</td>
                      <td className="negative">-{fold.testMaxDrawdownPercent.toFixed(2)}%</td>
                      <td>{fold.testSharpe.toFixed(2)}</td>
                      <td className={tone(fold.versusAssetCagrPercent)}>{signed(fold.versusAssetCagrPercent)}</td>
                      <td className={fold.passed ? 'positive' : 'negative'}>{fold.passed ? '通过' : '未过'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>

        <article className="rw-panel" style={{ boxShadow: 'none' }}>
          <header className="rw-panel-head">
            <div>
              <span>REGIME RADAR</span>
              <h3>{regime.title}</h3>
              <p>{regime.detail}</p>
            </div>
          </header>
          <div className="rw-validation-list">
            {regime.signals.map((signal) => (
              <div key={signal.name}>
                <span className={`rw-validation-icon ${signal.tone === 'support' ? 'pass' : signal.tone === 'challenge' ? 'fail' : 'warning'}`}>
                  {signal.tone === 'support' ? '↑' : signal.tone === 'challenge' ? '↓' : '·'}
                </span>
                <div>
                  <b>{signal.name}</b>
                  <small>{signal.value}</small>
                </div>
                <em className={signal.tone === 'support' ? 'pass' : signal.tone === 'challenge' ? 'fail' : 'warning'}>
                  {signal.tone === 'support' ? '偏多' : signal.tone === 'challenge' ? '偏空' : '中性'}
                </em>
              </div>
            ))}
          </div>
          <p style={{ marginTop: 10, color: '#888', fontSize: 11 }}>
            偏度 {risk.skewness.toFixed(2)} · 超额峰度 {risk.excessKurtosis.toFixed(2)} · {risk.summary}
          </p>
          {purgedValidation && (
            <p style={{ marginTop: 8, color: '#9aa', fontSize: 11 }}>
              {purgedValidation.summary}
            </p>
          )}
        </article>
      </div>

      {regimeConditional && regimeConditional.buckets.length > 0 && (
        <div className="rw-table-wrap" style={{ marginTop: 12 }}>
          <table className="rw-table">
            <thead>
              <tr>
                <th>市场状态桶</th>
                <th>天数</th>
                <th>收益</th>
                <th>年化</th>
                <th>回撤</th>
                <th>Sharpe</th>
              </tr>
            </thead>
            <tbody>
              {regimeConditional.buckets.map((bucket) => (
                <tr key={bucket.label}>
                  <td>{bucket.title}</td>
                  <td>{bucket.tradingDays}</td>
                  <td className={tone(bucket.totalReturnPercent)}>{signed(bucket.totalReturnPercent)}</td>
                  <td className={tone(bucket.cagrPercent)}>{signed(bucket.cagrPercent)}</td>
                  <td className="negative">-{bucket.maxDrawdownPercent.toFixed(2)}%</td>
                  <td>{bucket.sharpe.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p style={{ margin: '8px 0 0', color: '#888', fontSize: 11 }}>{regimeConditional.summary}</p>
        </div>
      )}
    </section>
  );
}

export function CurveCorrelationPanel({ result }: { result: BacktestResult }) {
  const labels = ['策略', '标的', '黄金', '现金'];
  const series = [
    result.curve.map((point) => point.strategyValue),
    result.curve.map((point) => point.assetBenchmarkValue),
    result.curve.map((point) => point.goldBenchmarkValue),
    result.curve.map((point) => point.cashBenchmarkValue),
  ];

  const returns = series.map((values) => {
    const out: number[] = [];
    for (let index = 1; index < values.length; index += 1) {
      const prev = values[index - 1];
      if (prev > 0) out.push(values[index] / prev - 1);
    }
    return out;
  });

  const corr = (a: number[], b: number[]) => {
    const n = Math.min(a.length, b.length);
    if (n < 10) return 0;
    const xs = a.slice(-n);
    const ys = b.slice(-n);
    const meanX = xs.reduce((sum, value) => sum + value, 0) / n;
    const meanY = ys.reduce((sum, value) => sum + value, 0) / n;
    let cov = 0;
    let varX = 0;
    let varY = 0;
    for (let index = 0; index < n; index += 1) {
      const dx = xs[index] - meanX;
      const dy = ys[index] - meanY;
      cov += dx * dy;
      varX += dx * dx;
      varY += dy * dy;
    }
    if (varX <= 0 || varY <= 0) return 0;
    return cov / Math.sqrt(varX * varY);
  };

  const matrix = returns.map((row, rowIndex) => returns.map((col, colIndex) => (
    rowIndex === colIndex ? 1 : Number(corr(row, col).toFixed(2))
  )));

  return (
    <section className="rw-panel">
      <header className="rw-panel-head">
        <div>
          <span>CORRELATION HEATMAP</span>
          <h3>策略与基准收益相关</h3>
          <p>用本次回测净值日收益估算；用于观察拥挤与对冲，不用于自动下单。</p>
        </div>
      </header>
      <div className="rw-table-wrap" style={{ marginTop: 10 }}>
        <table className="rw-table">
          <thead>
            <tr>
              <th></th>
              {labels.map((label) => <th key={label}>{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {matrix.map((row, rowIndex) => (
              <tr key={labels[rowIndex]}>
                <td><b>{labels[rowIndex]}</b></td>
                {row.map((value, colIndex) => (
                  <td
                    key={`${rowIndex}-${colIndex}`}
                    style={{
                      background: `rgba(${value >= 0 ? '0,200,83' : '255,82,82'}, ${Math.min(0.55, Math.abs(value) * 0.55)})`,
                      color: '#f2f2f2',
                      fontFamily: 'var(--os-mono, Consolas, monospace)',
                    }}
                  >
                    {value.toFixed(2)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
