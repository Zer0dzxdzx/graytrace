import type { AnalysisRunResult } from '../../api/analyze';
import type { ReviewDecision, ReviewTargetType } from '../../api/cases';
import { relationMeta, riskTypeLabel, RISK_LEVEL_META } from '../../constants/colors';
import { entityName, entityTypeLabel } from '../../constants/entities';
import { findingSources } from '../../utils/report';
import { decisionLabel } from '../Review/labels';

type Data = Pick<AnalysisRunResult, 'cleanIntels' | 'entities' | 'relations' | 'riskFindings' | 'evidenceItems'>;

const TARGET_LABELS: Record<ReviewTargetType, string> = { risk: '风险', entity: '实体', relation: '关系' };

/** 有驳回的结论时，写在「报告章节」下面 */
export const BEFORE_REVIEW_NOTE = '正文是复核之前写的，驳回的结论在标题里标出。';

/** 人工复核怎么写进报告，页面、Markdown 和 PDF 都用它：驳回的不进开头那句和对抗方案，在别处标出「已驳回」。 */
export function applyDecisions<T extends Data>(data: T, decisions: ReviewDecision[]) {
  const verdicts = new Map(decisions.map((item) => [`${item.targetType}:${item.targetId}`, item.decision]));
  const notRejected = (type: ReviewTargetType) => ({ id }: { id: string }) => verdicts.get(`${type}:${id}`) !== 'rejected';
  const riskFindings = data.riskFindings.filter(notRejected('risk'));

  /** 「诈骗引流，材料 3，高危」。找不到对象时只能写编号 */
  function nameOf({ targetType, targetId }: ReviewDecision): string {
    const entityOf = (id: string) => data.entities.find((entity) => entity.id === id);
    if (targetType === 'risk') {
      const finding = data.riskFindings.find(({ id }) => id === targetId);
      return finding ? `${riskTypeLabel(finding.riskType)}，${findingSources(data, finding)}，${RISK_LEVEL_META[finding.riskLevel].label}` : targetId;
    }
    if (targetType === 'entity') {
      const entity = entityOf(targetId);
      return entity ? `${entityTypeLabel(entity.type)}：${entity.valueMasked}` : targetId;
    }
    const relation = data.relations.find(({ id }) => id === targetId);
    if (!relation) return targetId;
    const [from, to] = [relation.sourceEntityId, relation.targetEntityId].map((id) => {
      const entity = entityOf(id);
      return entity ? entityName(entity) : id;
    });
    return `${from} ${relationMeta(relation.relationType).label} ${to}`;
  }

  return {
    /** 去掉驳回的结论和实体以后，剩下的数据 */
    kept: { ...data, riskFindings, entities: data.entities.filter(notRejected('entity')) },
    rejectedRisks: data.riskFindings.length - riskFindings.length,
    /** 「已驳回」「已通过」，没有复核过就没有 */
    verdictOf: (type: ReviewTargetType, id: string): string | undefined => {
      const decision = verdicts.get(`${type}:${id}`);
      return decision && decisionLabel(decision);
    },
    /** 复核记录表的每一行 */
    records: decisions.map((item) => [TARGET_LABELS[item.targetType], nameOf(item), decisionLabel(item.decision), item.note ?? '']),
  };
}
