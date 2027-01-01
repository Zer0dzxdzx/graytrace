import type { EvidenceItem, EvidenceType, QualityIssueType } from '../../../../contracts/generated/types';
import type { AnalysisRunResult } from '../../api/analyze';
import { sourceNumber } from '../../components/SourceStrip/quotes';
import { QUALITY_ISSUE_META } from '../../constants/colors';

const EVIDENCE_TYPE_LABELS: Record<EvidenceType, string> = {
  source_quote: '原文摘录',
  derived: '派生证据',
};

/** 遇到前端还不认识的类型，原样写出类型名。 */
export function evidenceTypeLabel(type: string): string {
  return EVIDENCE_TYPE_LABELS[type as EvidenceType] ?? type;
}

/** 摘录是从材料里截出来的一段，只在真的截断的那一头写省略号。 */
export function excerptEdges(result: Pick<AnalysisRunResult, 'cleanIntels'>, item: EvidenceItem): [before: string, after: string] {
  const number = sourceNumber(result, item.sourceIntelId);
  if (!number) return ['', ''];
  const whole = result.cleanIntels[number - 1].cleanTextMasked;
  return [whole.startsWith(item.quoteMasked) ? '' : '…', whole.endsWith(item.quoteMasked) ? '' : '…'];
}

export function qualityIssueLabel(type: string): string {
  return QUALITY_ISSUE_META[type as QualityIssueType]?.label ?? type;
}
