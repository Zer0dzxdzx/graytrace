import type { Relation, RiskFinding } from '../../../../../contracts/generated/types';
import type { AnalysisCase, CaseSnapshot, ReviewDecision } from '../../../api/cases';
import { buildCase } from '../../../case/buildCase';
import { caseOf, onMessage, SAMPLE_MESSAGES, snapshotOf } from '../../../case/fixtures';
import { RULE_NOTE } from '../../../utils/report';
import { caseReport } from '../Report/caseReport';
import { applyDecisions } from './reviewed';

/** 材料 1 引流进群，材料 3 的号连着一笔钱，材料 5 整段打码。每条的说明都由规则写。 */
export const MESSAGES = SAMPLE_MESSAGES.map((message, i) => ({
  ...message,
  says: `材料 ${i + 1} 的说明。${RULE_NOTE}`,
}));
MESSAGES[2] = { ...MESSAGES[2], has: [...MESSAGES[2].has!, ['amount', '600 元']] };

const relation = (
  id: string,
  n: number,
  sourceEntityId: string,
  relationType: Relation['relationType'],
  targetEntityId: string,
): Relation => ({
  id,
  sourceEntityId: `entity-${sourceEntityId}`,
  targetEntityId: `entity-${targetEntityId}`,
  relationType,
  evidenceIds: [`ev${n}`],
  confidence: 0.8,
});

const RELATIONS = [
  relation('r1', 1, 'wx_****abc', 'lures_to', '内部学习群'),
  relation('r2', 3, 'wx_****teach31', 'transacts_via', '600 元'),
];

export const snapshotWith = (more: Partial<CaseSnapshot> = {}): CaseSnapshot => ({
  ...snapshotOf(MESSAGES),
  relations: RELATIONS,
  ...more,
});

/** 三条判完：两条确认，一条误报。材料 2、4 没看过。 */
export const JUDGED: ReviewDecision[] = [
  onMessage(1, 'approved'),
  onMessage(3, 'approved'),
  onMessage(5, 'rejected', { reason: 'evidence' }),
];

export const judgedCase = (rest: Partial<AnalysisCase> = {}): AnalysisCase =>
  caseOf(MESSAGES, {
    status: 'in_review',
    analysisSnapshot: snapshotWith(),
    reviewDecisions: JUDGED,
    ...rest,
  });

/** 判完以后，又从清单里去掉了这几个对象。总述写到了材料 1 和 3 的号。 */
export function caseWithout(...values: string[]): AnalysisCase {
  const snapshot = snapshotWith();
  const overview = {
    heading: '整体情况',
    body: 'wx_****abc 和 wx_****teach31 的话术很像。',
    evidenceIds: ['ev1', 'ev3'],
  };
  const sections = [...snapshot.report!.sections, overview];
  return judgedCase({
    analysisSnapshot: { ...snapshot, report: { ...snapshot.report!, sections } },
    reviewDecisions: [
      ...JUDGED,
      ...values.map((value) => ({
        targetType: 'entity' as const,
        targetId: `entity-${value}`,
        decision: 'rejected' as const,
      })),
    ],
  });
}

/** 后端给过的结论都带随机编号，旧案件里判的就是这种编号 */
export const onFinding = (
  n: number,
  decision: ReviewDecision['decision'],
  more: Partial<ReviewDecision> = {},
): ReviewDecision => ({ targetType: 'risk', targetId: `m${n}-risk1`, decision, ...more });

export const secondFinding: RiskFinding = {
  id: 'm1-risk2',
  riskType: 'tool_trade',
  riskLevel: 'low',
  confidence: 0.6,
  evidenceIds: ['ev1'],
};

export function reviewedOf(item: AnalysisCase) {
  const view = buildCase(item);
  return { view, reviewed: applyDecisions(view, item.reviewDecisions) };
}

export function reportOf(item: AnalysisCase) {
  const view = buildCase(item);
  return { view, report: caseReport(item, view) };
}
