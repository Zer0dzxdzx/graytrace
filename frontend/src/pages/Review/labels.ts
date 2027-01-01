import type { CaseStatus, ReviewDecisionValue } from '../../api/cases';

const CASE_STATUS_LABELS: Record<CaseStatus, string> = {
  new: '待复核',
  in_review: '复核中',
  closed: '已关闭',
};

const DECISION_LABELS: Record<ReviewDecisionValue, string> = {
  approved: '已通过',
  rejected: '已驳回',
  corrected: '已修正',
};

// 后端以后可能增加新的状态，前端不认识时原样写出来

export function caseStatusLabel(status: string): string {
  return CASE_STATUS_LABELS[status as CaseStatus] ?? status;
}

export function decisionLabel(decision: string): string {
  return DECISION_LABELS[decision as ReviewDecisionValue] ?? decision;
}
