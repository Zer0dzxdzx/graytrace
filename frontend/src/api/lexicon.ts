import type { ApiResponse } from '../../../contracts/generated/types';

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '';
const REVIEW_HEADERS = { 'X-GrayTrace-Local-Review': '1' };

export interface LexiconStats {
  mainLexiconSize: number;
  pendingCount: number;
  lexiconVersion: string;
}

export interface PendingCandidate {
  slang: string;
  frequency: number;
  sourceIntels: string[];
  contexts: string[];
  firstSeen: string;
  lastSeen: string;
}

export interface MainTerm {
  word: string;
  aliases: string[];
}

export interface LexiconReviewResult {
  action: 'accepted' | 'merged' | 'rejected';
  slang: string;
  lexiconVersion: string;
  targetWord: string | null;
}

function reviewHeaders(
  reviewToken?: string,
  headers?: Record<string, string>,
): Record<string, string> {
  const token = reviewToken?.trim();
  return {
    ...headers,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...REVIEW_HEADERS,
  };
}

async function readOk<T>(response: Response): Promise<T> {
  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  const body = (await response.json()) as ApiResponse<T>;
  if (!body.ok) {
    throw new Error(body.error?.message ?? '词库请求失败');
  }
  if (body.data === undefined || body.data === null) {
    throw new Error('词库响应缺少数据');
  }
  return body.data;
}

async function readErrorMessage(response: Response): Promise<string> {
  const fallback = `词库请求失败（${response.status}）`;
  try {
    const body = (await response.json()) as {
      detail?: unknown;
      error?: { message?: unknown };
    };
    if (typeof body.detail === 'string' && body.detail.trim()) {
      return body.detail;
    }
    if (typeof body.error?.message === 'string' && body.error.message.trim()) {
      return body.error.message;
    }
  } catch {
    return fallback;
  }
  return fallback;
}

export async function getLexiconStats(): Promise<LexiconStats> {
  try {
    return await readOk<LexiconStats>(
      await fetch(`${BASE_URL}/api/lexicon/stats`),
    );
  } catch (e) {
    if (e instanceof Error) {
      throw e;
    }
    throw new Error('词库状态加载失败，请稍后重试');
  }
}

export async function getLexiconPending(): Promise<PendingCandidate[]> {
  try {
    return await readOk<PendingCandidate[]>(
      await fetch(`${BASE_URL}/api/lexicon/pending`),
    );
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('词库请求失败')) {
      throw e;
    }
    throw new Error('词库服务连接失败，请确认后端服务正在运行');
  }
}

export async function getLexiconMainTerms(): Promise<MainTerm[]> {
  return readOk<MainTerm[]>(
    await fetch(`${BASE_URL}/api/lexicon/main-terms`),
  );
}

export async function acceptLexiconCandidate(
  slang: string,
  reviewToken?: string,
): Promise<LexiconReviewResult> {
  return readOk<LexiconReviewResult>(
    await fetch(`${BASE_URL}/api/lexicon/pending/${encodeURIComponent(slang)}/accept`, {
      method: 'POST',
      headers: reviewHeaders(reviewToken),
    }),
  );
}

export async function mergeLexiconCandidate(
  slang: string,
  targetWord: string,
  reviewToken?: string,
): Promise<LexiconReviewResult> {
  return readOk<LexiconReviewResult>(
    await fetch(`${BASE_URL}/api/lexicon/pending/${encodeURIComponent(slang)}/merge`, {
      method: 'POST',
      headers: reviewHeaders(reviewToken, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ targetWord }),
    }),
  );
}

export async function rejectLexiconCandidate(
  slang: string,
  reason?: string,
  reviewToken?: string,
): Promise<LexiconReviewResult> {
  return readOk<LexiconReviewResult>(
    await fetch(`${BASE_URL}/api/lexicon/pending/${encodeURIComponent(slang)}/reject`, {
      method: 'POST',
      headers: reviewHeaders(reviewToken, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ reason: reason ?? null }),
    }),
  );
}
