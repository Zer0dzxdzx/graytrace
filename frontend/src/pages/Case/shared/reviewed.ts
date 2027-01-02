import type { ReviewDecision } from '../../../api/cases';
import type { CaseEntity, CaseMessage, CaseRelation, CaseView } from '../../../case/types';

/** 判断落到分析结果上以后，能写进报告、能交出去的部分 */
export interface Reviewed {
  /** 确认过的和人工补上的材料，最要紧的在前 */
  confirmed: CaseMessage[];
  /** 人工去掉的不在里面 */
  entities: CaseEntity[];
  /** 驳回过的不在里面，连着已去掉对象的也不在 */
  relations: CaseRelation[];
}

/** 旧案件里可能驳回过其中一条结论，后来又确认了整条材料：驳回的那条不写。全驳回过的，以后来的确认为准。 */
function withoutRejected(
  message: CaseMessage,
  isRejected: (findingId: string) => boolean,
): CaseMessage {
  const findings = message.findings.filter(({ id }) => !isRejected(id));
  return findings.length > 0 ? { ...message, findings, top: findings[0] } : message;
}

/**
 * 页面、Markdown、PDF 和处置清单都从这里取。认得现在对整条材料的判断，也认得旧案件里对结论、对象、关系的判断。
 * 一条材料算不算确认，buildCase 已经算好，这里只管挑出来。
 */
export function applyDecisions(view: CaseView, decisions: ReviewDecision[]): Reviewed {
  const rejected = new Set(
    decisions
      .filter((item) => item.decision === 'rejected')
      .map((item) => `${item.targetType}:${item.targetId}`),
  );
  const entities = view.entities.filter((entity) => !entity.isRemoved);
  const known = new Set(entities.map(({ id }) => id));
  return {
    confirmed: view.queue
      .filter(({ verdict }) => verdict === 'confirmed' || verdict === 'missed')
      .map((message) => withoutRejected(message, (id) => rejected.has(`risk:${id}`))),
    entities,
    relations: view.relations.filter(
      ({ id, sourceEntityId, targetEntityId }) =>
        !rejected.has(`relation:${id}`) && known.has(sourceEntityId) && known.has(targetEntityId),
    ),
  };
}
