import type { AnalysisRunResult } from './analyze';
import type { ApiResponse, PageData } from '../../../contracts/generated/types';

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '';

export type ReviewTargetType = 'entity' | 'risk' | 'relation';
export type ReviewDecisionValue = 'approved' | 'rejected' | 'corrected';
export type CaseStatus = 'new' | 'in_review' | 'closed';

export interface ReviewDecision {
  id?: string;
  targetType: ReviewTargetType;
  targetId: string;
  decision: ReviewDecisionValue;
  note?: string;
  correctedValueMasked?: string | null;
  createdAt?: string;
}

export interface AnalysisCase {
  id: string;
  title: string;
  status: CaseStatus;
  analysisSnapshot: AnalysisRunResult;
  reviewDecisions: ReviewDecision[];
  createdAt: string;
  updatedAt: string;
}

export interface CaseListItem {
  id: string;
  title: string;
  status: CaseStatus;
  entityCount: number;
  riskCount: number;
  reviewDecisionCount: number;
  createdAt: string;
  updatedAt: string;
}

export class CaseApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'CaseApiError';
    this.status = status;
  }
}

async function readOk<T>(response: Response): Promise<T> {
  if (!response.ok) {
    throw new CaseApiError(`案件请求失败（${response.status}）`, response.status);
  }

  const body = (await response.json()) as ApiResponse<T>;
  if (!body.ok) {
    throw new CaseApiError(body.error?.message ?? '案件请求失败', response.status);
  }
  return body.data;
}

export async function createCase(
  title: string,
  analysisSnapshot: AnalysisRunResult,
): Promise<AnalysisCase> {
  return readOk<AnalysisCase>(
    await fetch(`${BASE_URL}/api/cases`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, analysisSnapshot }),
    }),
  );
}

export async function listCases(): Promise<PageData<CaseListItem>> {
  return readOk<PageData<CaseListItem>>(await fetch(`${BASE_URL}/api/cases`));
}

export async function getCase(caseId: string): Promise<AnalysisCase> {
  return readOk<AnalysisCase>(await fetch(`${BASE_URL}/api/cases/${caseId}`));
}

export async function updateReviewDecisions(
  caseId: string,
  decisions: ReviewDecision[],
): Promise<AnalysisCase> {
  return readOk<AnalysisCase>(
    await fetch(`${BASE_URL}/api/cases/${caseId}/review-decisions`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decisions }),
    }),
  );
}
