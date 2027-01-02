import {
  closeCase,
  decideCase,
  renameCase,
  reopenCase,
  type AnalysisCase,
  type CaseProgress,
  type FalseAlarmReason,
} from '../api/cases';
import type { CaseMessage, Verdict } from './types';

export interface Target {
  targetType: 'message' | 'entity';
  targetId: string;
}

/** null 表示没有判断，或者收回判断 */
export type Decision = { decision: 'approved' | 'rejected'; reason?: FalseAlarmReason } | null;

/** 对案件的一次改动，一次改动就是一个请求 */
export type Change =
  | { kind: 'decide'; target: Target; to: Decision }
  | { kind: 'close' }
  | { kind: 'reopen' }
  | { kind: 'rename'; title: string };

export function isSameTarget(a: Target, b: Target): boolean {
  return a.targetType === b.targetType && a.targetId === b.targetId;
}

/** 改的是哪一处。两次改动改的是同一处时，以后一次为准。 */
export function placeOf(change: Change): string {
  if (change.kind === 'decide') return `${change.target.targetType}:${change.target.targetId}`;
  return change.kind === 'rename' ? 'title' : 'status';
}

/** 案件上现在对 target 的判断。旧案件里「改过」的对象没有去掉，算留着。 */
export function decisionOn({ reviewDecisions }: AnalysisCase, target: Target): Decision {
  const found = reviewDecisions.find(
    (item) => item.targetType === target.targetType && item.targetId === target.targetId,
  );
  return found
    ? {
        decision: found.decision === 'rejected' ? 'rejected' : 'approved',
        reason: found.reason ?? undefined,
      }
    : null;
}

/** 改动还没存上时，案件看起来该是什么样。时间等服务器给，这里不猜。 */
export function applyChange(record: AnalysisCase, change: Change): AnalysisCase {
  switch (change.kind) {
    case 'close':
      return { ...record, status: 'closed' };
    case 'reopen':
      return { ...record, status: 'in_review', closedAt: null };
    case 'rename':
      return { ...record, title: change.title };
    case 'decide': {
      const {
        target: { targetType, targetId },
        to,
      } = change;
      const others = record.reviewDecisions.filter(
        (item) => item.targetType !== targetType || item.targetId !== targetId,
      );
      return {
        ...record,
        status: 'in_review',
        reviewDecisions: to ? [...others, { targetType, targetId, ...to }] : others,
      };
    }
  }
}

export function sendChange(caseId: string, change: Change): Promise<CaseProgress> {
  switch (change.kind) {
    case 'close':
      return closeCase(caseId);
    case 'reopen':
      return reopenCase(caseId);
    case 'rename':
      return renameCase(caseId, change.title);
    case 'decide':
      return decideCase(caseId, { ...change.target, ...(change.to ?? { decision: 'withdrawn' }) });
  }
}

/** 有风险结论的只能判确认或误报，没有的只能判人工补上或没问题。不合适就返回 undefined。 */
export function decisionFor(
  message: CaseMessage,
  verdict: Verdict,
  reason?: FalseAlarmReason,
): Decision | undefined {
  const isForRisky = verdict === 'confirmed' || verdict === 'falseAlarm';
  if (Boolean(message.top) !== isForRisky) return undefined;
  return {
    decision: verdict === 'confirmed' || verdict === 'missed' ? 'approved' : 'rejected',
    reason: verdict === 'falseAlarm' ? reason : undefined,
  };
}
