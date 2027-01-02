import { ApiError, request } from './request';

export interface LexiconStats {
  mainLexiconSize: number;
  pendingCount: number;
  lexiconVersion: string;
}

/** 等着审的新词 */
export interface PendingCandidate {
  slang: string;
  /** 在几条材料里出现过 */
  frequency: number;
  sourceIntels: string[];
  /** 最近三次出现时的前后文。案件按访客分开时服务器不存，是空的 */
  contexts: string[];
  firstSeen: string;
  lastSeen: string;
}

/** 已经收录的词 */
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

async function lexicon<T>(path: string, init?: RequestInit): Promise<T> {
  const data = await request<T | undefined>('词库', `/api/lexicon${path}`, init);
  if (data === undefined || data === null) throw new ApiError('词库响应缺少数据', 200);
  return data;
}

/** 审词的接口都要带本机标记；服务器设了审核口令时，还要带口令。 */
function review(
  slang: string,
  action: 'accept' | 'merge' | 'reject',
  token = '',
  data?: object,
): Promise<LexiconReviewResult> {
  const headers: Record<string, string> = { 'X-GrayTrace-Local-Review': '1' };
  if (token.trim()) headers.Authorization = `Bearer ${token.trim()}`;
  if (data) headers['Content-Type'] = 'application/json';
  return lexicon(`/pending/${encodeURIComponent(slang)}/${action}`, {
    method: 'POST',
    headers,
    body: data && JSON.stringify(data),
  });
}

export function getLexiconStats(): Promise<LexiconStats> {
  return lexicon('/stats');
}

export function getLexiconPending(): Promise<PendingCandidate[]> {
  return lexicon('/pending');
}

export function getLexiconMainTerms(): Promise<MainTerm[]> {
  return lexicon('/main-terms');
}

/** 收进词库。没有权限是 403。 */
export function acceptLexiconCandidate(
  slang: string,
  token?: string,
): Promise<LexiconReviewResult> {
  return review(slang, 'accept', token);
}

/** 算作已有的词 targetWord 的一种变体。 */
export function mergeLexiconCandidate(
  slang: string,
  targetWord: string,
  token?: string,
): Promise<LexiconReviewResult> {
  return review(slang, 'merge', token, { targetWord });
}

export function rejectLexiconCandidate(
  slang: string,
  reason?: string,
  token?: string,
): Promise<LexiconReviewResult> {
  return review(slang, 'reject', token, { reason: reason ?? null });
}
