import type { ResearchReadinessGate } from '@shared/market-research.interface';

export default function ReadinessCockpit({
  readiness,
}: {
  readiness: ResearchReadinessGate;
}) {
  return (
    <section className="rw-panel" data-tour="readiness-cockpit">
      <header className="rw-panel-head">
        <div>
          <span>READINESS COCKPIT</span>
          <h3>研究就绪驾驶舱</h3>
          <p>{readiness.summary}</p>
        </div>
        <b className={readiness.readyForSimulationOnly ? 'positive' : 'negative'}>
          {readiness.score}/100 · {readiness.grade}
        </b>
      </header>
      <div className="rw-validation-list" style={{ marginTop: 10 }}>
        {readiness.checklist.map((item) => (
          <div key={item.name}>
            <span className={`rw-validation-icon ${item.passed ? 'pass' : 'fail'}`}>
              {item.passed ? '✓' : '!'}
            </span>
            <div>
              <b>{item.name}</b>
              <small>{item.detail}</small>
            </div>
            <em className={item.passed ? 'pass' : 'fail'}>{item.passed ? '通过' : '未过'}</em>
          </div>
        ))}
      </div>
      {readiness.blockers.length > 0 && (
        <ul style={{ margin: '10px 0 0', paddingLeft: 18, color: '#ffb300', fontSize: 11, lineHeight: 1.55 }}>
          {readiness.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}
        </ul>
      )}
      <p style={{ margin: '10px 0 0', color: '#888', fontSize: 11 }}>
        即使全部通过，也只允许虚拟模拟；真实交易仍默认关闭。
      </p>
    </section>
  );
}
