import { crossBorderAuditResult } from '../../client/src/features/research-workspace/cross-border-audit-result';

describe('cross-border audit public snapshot', () => {
  it('shows the failed gate and never authorizes money', () => {
    expect(crossBorderAuditResult.status).toBe('not_authorized');
    expect(crossBorderAuditResult.policyAction).toBe('cash');
    expect(crossBorderAuditResult.premiumGateApplied).toBe(false);
    expect(crossBorderAuditResult.forwardObservationAuthorized).toBe(false);
    expect(crossBorderAuditResult.realMoneyAllowed).toBe(false);
  });

  it('compares against gold and low-cost direct-market ETFs honestly', () => {
    expect(crossBorderAuditResult.strategies.X2.totalReturn).toBeGreaterThan(
      crossBorderAuditResult.benchmarks['518880黄金ETF'].totalReturn,
    );
    expect(crossBorderAuditResult.strategies.X2.totalReturn).toBeLessThan(
      crossBorderAuditResult.benchmarks.QQQM_CNY.totalReturn,
    );
  });

  it('retains 200 null trials and insufficient rolling windows', () => {
    expect(crossBorderAuditResult.antiOverfit.permutationCount).toBeGreaterThanOrEqual(100);
    expect(crossBorderAuditResult.antiOverfit.whiteNoiseCount).toBeGreaterThanOrEqual(100);
    expect(crossBorderAuditResult.antiOverfit.rollingWindowCount).toBeLessThan(
      crossBorderAuditResult.antiOverfit.requiredRollingWindowCount,
    );
  });

  it('exports only public summary fields', () => {
    expect(crossBorderAuditResult.privacy).toEqual({
      containsPrivateHistory: false,
      visibility: 'public_research_summary',
      personalNotesIncluded: false,
      accountInformationIncluded: false,
    });
  });
});
