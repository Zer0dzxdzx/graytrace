import type { RiskFinding, RiskLevel } from '../../../contracts/generated/types';

/** 等级的先后，数字大的更要紧 */
export const LEVEL_RANK: Record<RiskLevel, number> = { high: 3, medium: 2, low: 1 };

/** 高危在前，同级按系统有多大把握排。 */
export function rankFindings(findings: RiskFinding[]): RiskFinding[] {
  return [...findings].sort(
    (a, b) =>
      (LEVEL_RANK[b.riskLevel] ?? 0) - (LEVEL_RANK[a.riskLevel] ?? 0) ||
      b.confidence - a.confidence,
  );
}
