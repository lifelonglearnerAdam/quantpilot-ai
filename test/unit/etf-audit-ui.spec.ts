import { etfAuditResult } from '../../client/src/features/research-workspace/etf-audit-result';

describe('ETF locked final audit contract', () => {
  const candidate = etfAuditResult.comparisons.find((item) => item.candidate)!;

  it('is private, locked, single-run and rejected from simulation', () => {
    expect(etfAuditResult.visibility).toBe('private');
    expect(etfAuditResult.resultLocked).toBe(true);
    expect(etfAuditResult.finalTestRuns).toBe(1);
    expect(etfAuditResult.simulationGatePassed).toBe(false);
    expect(etfAuditResult.status).toBe('rejected');
  });

  it('preserves the preregistered 4-of-11 gate result', () => {
    expect(etfAuditResult.gates).toHaveLength(11);
    expect(etfAuditResult.gates.filter((gate) => gate.passed)).toHaveLength(4);
  });

  it('does not hide that the locked candidate lost money and trailed simple controls', () => {
    expect(candidate.ending).toBeLessThan(10_000);
    expect(candidate.cagr).toBeLessThan(0);
    for (const benchmark of ['沪深300ETF持有', '黄金ETF持有', 'ETF池等权']) {
      expect(candidate.ending).toBeLessThan(
        etfAuditResult.comparisons.find((item) => item.name === benchmark)!.ending,
      );
    }
  });

  it('keeps cost deterioration monotonic and exposes the parameter cliff', () => {
    const costStress = etfAuditResult.stress.slice(0, 3);
    expect(costStress[1].cagr).toBeLessThan(costStress[0].cagr);
    expect(costStress[2].cagr).toBeLessThan(costStress[1].cagr);
    expect(etfAuditResult.stress.find((item) => item.name === '邻域90/180')!.cagr).toBeGreaterThan(0);
    expect(etfAuditResult.stress.find((item) => item.name === '锁定120/200')!.cagr).toBeLessThan(0);
    expect(etfAuditResult.stress.find((item) => item.name === '邻域150/220')!.cagr).toBeGreaterThan(0);
  });
});
