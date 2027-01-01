import type { AnalysisRunResult } from '../../api/analyze';

/** 旧案件的快照可能缺字段，补成空数组。 */
export function completeSnapshot(snapshot: AnalysisRunResult): AnalysisRunResult {
  return {
    ...snapshot,
    cleanIntels: snapshot.cleanIntels ?? [],
    entities: snapshot.entities ?? [],
    relations: snapshot.relations ?? [],
    riskFindings: snapshot.riskFindings ?? [],
    evidenceItems: snapshot.evidenceItems ?? [],
  };
}
