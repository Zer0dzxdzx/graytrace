import type { PageData, RiskLevel } from '../../../contracts/generated/types';
import type { AnalysisRunResult } from './analyze';
import { request, withJson } from './request';

/** 新界面只写 message 和 entity；risk、relation 只为读旧案件 */
export type ReviewTargetType = 'message' | 'entity' | 'risk' | 'relation';
/** corrected 只在旧案件里有 */
export type ReviewDecisionValue = 'approved' | 'rejected' | 'corrected';
/** withdrawn = 收回这一条判断 */
export type DecisionInput = 'approved' | 'rejected' | 'withdrawn';
/** 正常聊天、证据不够、黑话认错了、其他 */
export type FalseAlarmReason = 'normal' | 'evidence' | 'slang' | 'other';
export type CaseStatus = 'new' | 'in_review' | 'closed';

export interface ReviewDecision {
  id?: string;
  targetType: ReviewTargetType;
  targetId: string;
  decision: ReviewDecisionValue;
  reason?: FalseAlarmReason | null;
  note?: string;
  correctedValueMasked?: string | null;
  createdAt?: string;
}

/** 只增不改的记录，编号和时间都由服务器给 */
export interface CaseEvent {
  seq: number;
  at: string;
  action: 'created' | 'decided' | 'withdrawn' | 'closed' | 'reopened' | 'renamed';
  targetType?: ReviewTargetType | null;
  targetId?: string | null;
  decision?: 'approved' | 'rejected' | null;
  reason?: string | null;
  note?: string | null;
}

/** 分析结果里后来才有的，以前存的案件没有 */
type AddedLater = 'materialNumbers' | 'failedIntelIds';

/** 存进案件的分析结果。messageTimes 和 messageOrigins 跟 cleanIntels 一一对应，不知道的写 null */
export interface CaseSnapshot
  extends Omit<AnalysisRunResult, AddedLater>, Partial<Pick<AnalysisRunResult, AddedLater>> {
  /** 消息是什么时候发的。只有导入的文件自己带时间才写 */
  messageTimes?: Array<string | null>;
  /** 回原系统找这条材料的线索：「截图第 2 条」 */
  messageOrigins?: Array<string | null>;
}

export interface AnalysisCase {
  id: string;
  title: string;
  status: CaseStatus;
  analysisSnapshot: CaseSnapshot;
  reviewDecisions: ReviewDecision[];
  events: CaseEvent[];
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
}

/** 每次改动以后服务器返回的样子，不带分析结果 */
export type CaseProgress = Omit<AnalysisCase, 'analysisSnapshot'>;

export interface CaseListItem {
  id: string;
  title: string;
  status: CaseStatus;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  reportId: string | null;
  /** 材料数 */
  messageCount: number;
  /** 有风险结论的材料数 */
  suspiciousCount: number;
  /** 其中高危 */
  highCount: number;
  /** 有风险、还没判 */
  openCount: number;
  openHighCount: number;
  /** 没风险结论、还没看过。没分析成的不算在里面 */
  unreadCount: number;
  /** 没分析成、还没人看过 */
  failedCount: number;
  /** 系统没判出风险，人标成有问题的 */
  missedCount: number;
  /** 最要紧的一条，判成误报的不算 */
  topRisk: {
    level: RiskLevel;
    riskType: string;
    messageNumber: number;
    quoteMasked: string;
  } | null;
}

export interface DecisionRequest {
  targetType: 'message' | 'entity';
  targetId: string;
  decision: DecisionInput;
  reason?: FalseAlarmReason;
  note?: string;
}

const pathOf = (caseId: string) => `/api/cases/${encodeURIComponent(caseId)}`;

export function listCases(): Promise<PageData<CaseListItem>> {
  return request('案件', '/api/cases');
}

export function createCase(title: string, analysisSnapshot: CaseSnapshot): Promise<AnalysisCase> {
  return request('案件', '/api/cases', withJson('POST', { title, analysisSnapshot }));
}

export function getCase(caseId: string): Promise<AnalysisCase> {
  return request('案件', pathOf(caseId));
}

export function renameCase(caseId: string, title: string): Promise<CaseProgress> {
  return request('案件', pathOf(caseId), withJson('PATCH', { title }));
}

/** 一次一条。已结案是 409。 */
export function decideCase(caseId: string, decision: DecisionRequest): Promise<CaseProgress> {
  return request('案件', `${pathOf(caseId)}/decisions`, withJson('POST', decision));
}

/** 还有没判的风险是 409。 */
export function closeCase(caseId: string): Promise<CaseProgress> {
  return request('案件', `${pathOf(caseId)}/close`, { method: 'POST' });
}

export function reopenCase(caseId: string): Promise<CaseProgress> {
  return request('案件', `${pathOf(caseId)}/reopen`, { method: 'POST' });
}

export function deleteCase(caseId: string): Promise<{ deleted: true }> {
  return request('案件', pathOf(caseId), { method: 'DELETE' });
}
