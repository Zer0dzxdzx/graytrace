import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  acceptLexiconCandidate,
  getLexiconPending,
  getLexiconStats,
  getLexiconMainTerms,
  mergeLexiconCandidate,
  rejectLexiconCandidate,
  type LexiconReviewResult,
  type LexiconStats,
  type MainTerm,
  type PendingCandidate,
} from './lexicon';
import type { ApiResponse } from '../../../contracts/generated/types';

function mockOkResponse<T>(data: T): ApiResponse<T> {
  return { ok: true as const, data, error: null };
}

describe('lexicon api', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('returns live stats from backend response', async () => {
    const stats: LexiconStats = {
      mainLexiconSize: 40,
      pendingCount: 14,
      lexiconVersion: 'v1',
    };
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(mockOkResponse(stats)),
    } as Response);

    await expect(getLexiconStats()).resolves.toEqual(stats);
  });

  it('throws instead of returning demo stats when stats request fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 503,
      json: () => Promise.resolve({}),
    } as Response);

    await expect(getLexiconStats()).rejects.toThrow('词库请求失败（503）');
  });

  it('uses backend detail message for non-2xx review failures', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 422,
      json: () => Promise.resolve({ detail: '这个词主词库里已经有了' }),
    } as Response);

    await expect(acceptLexiconCandidate('资料群')).rejects.toThrow('这个词主词库里已经有了');
  });

  it('throws when backend response omits data', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ ok: true, error: null }),
    } as Response);

    await expect(getLexiconStats()).rejects.toThrow('词库响应缺少数据');
  });

  it('throws instead of returning demo pending candidates when pending request fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('NetworkError'));

    await expect(getLexiconPending()).rejects.toThrow('网络请求失败，请检查网络连接后重试');
  });

  it('returns pending candidates from backend response', async () => {
    const pending: PendingCandidate[] = [
      {
        slang: '压力测试',
        frequency: 4,
        sourceIntels: ['intel-007'],
        contexts: ['完成压力测试再开正式包'],
        firstSeen: '2026-06-04T16:00:00+08:00',
        lastSeen: '2026-06-06T09:15:00+08:00',
      },
    ];
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(mockOkResponse(pending)),
    } as Response);

    await expect(getLexiconPending()).resolves.toEqual(pending);
  });

  it('returns main terms for merge targets', async () => {
    const terms: MainTerm[] = [
      { word: '进群', aliases: ['拉群'] },
      { word: '纯C源', aliases: [] },
    ];
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(mockOkResponse(terms)),
    } as Response);

    await expect(getLexiconMainTerms()).resolves.toEqual(terms);
  });

  it('posts accept action for a pending candidate', async () => {
    const result: LexiconReviewResult = {
      action: 'accepted',
      slang: '资料群',
      lexiconVersion: 'v2',
      targetWord: null,
    };
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(mockOkResponse(result)),
    } as Response);

    await expect(acceptLexiconCandidate('资料群')).resolves.toEqual(result);
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/lexicon/pending/%E8%B5%84%E6%96%99%E7%BE%A4/accept',
      {
        credentials: 'include',
        method: 'POST',
        headers: { 'X-GrayTrace-Local-Review': '1' },
      },
    );
  });

  it('posts accept action with a bearer review token when provided', async () => {
    const result: LexiconReviewResult = {
      action: 'accepted',
      slang: '资料群',
      lexiconVersion: 'v2',
      targetWord: null,
    };
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(mockOkResponse(result)),
    } as Response);

    await expect(acceptLexiconCandidate('资料群', 'server-secret')).resolves.toEqual(result);
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/lexicon/pending/%E8%B5%84%E6%96%99%E7%BE%A4/accept',
      {
        credentials: 'include',
        method: 'POST',
        headers: {
          Authorization: 'Bearer server-secret',
          'X-GrayTrace-Local-Review': '1',
        },
      },
    );
  });

  it('posts merge action with target word', async () => {
    const result: LexiconReviewResult = {
      action: 'merged',
      slang: '资料群',
      lexiconVersion: 'v2',
      targetWord: '进群',
    };
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(mockOkResponse(result)),
    } as Response);

    await expect(mergeLexiconCandidate('资料群', '进群')).resolves.toEqual(result);
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/lexicon/pending/%E8%B5%84%E6%96%99%E7%BE%A4/merge',
      {
        credentials: 'include',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-GrayTrace-Local-Review': '1' },
        body: JSON.stringify({ targetWord: '进群' }),
      },
    );
  });

  it('posts merge action with a bearer review token when provided', async () => {
    const result: LexiconReviewResult = {
      action: 'merged',
      slang: '资料群',
      lexiconVersion: 'v2',
      targetWord: '进群',
    };
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(mockOkResponse(result)),
    } as Response);

    await expect(mergeLexiconCandidate('资料群', '进群', 'server-secret')).resolves.toEqual(result);
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/lexicon/pending/%E8%B5%84%E6%96%99%E7%BE%A4/merge',
      {
        credentials: 'include',
        method: 'POST',
        headers: {
          Authorization: 'Bearer server-secret',
          'Content-Type': 'application/json',
          'X-GrayTrace-Local-Review': '1',
        },
        body: JSON.stringify({ targetWord: '进群' }),
      },
    );
  });

  it('posts reject action with optional reason', async () => {
    const result: LexiconReviewResult = {
      action: 'rejected',
      slang: '资料群',
      lexiconVersion: 'v1',
      targetWord: null,
    };
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(mockOkResponse(result)),
    } as Response);

    await expect(rejectLexiconCandidate('资料群', '误报')).resolves.toEqual(result);
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/lexicon/pending/%E8%B5%84%E6%96%99%E7%BE%A4/reject',
      {
        credentials: 'include',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-GrayTrace-Local-Review': '1' },
        body: JSON.stringify({ reason: '误报' }),
      },
    );
  });

  it('posts reject action with a bearer review token when provided', async () => {
    const result: LexiconReviewResult = {
      action: 'rejected',
      slang: '资料群',
      lexiconVersion: 'v1',
      targetWord: null,
    };
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(mockOkResponse(result)),
    } as Response);

    await expect(rejectLexiconCandidate('资料群', '误报', 'server-secret')).resolves.toEqual(
      result,
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/lexicon/pending/%E8%B5%84%E6%96%99%E7%BE%A4/reject',
      {
        credentials: 'include',
        method: 'POST',
        headers: {
          Authorization: 'Bearer server-secret',
          'Content-Type': 'application/json',
          'X-GrayTrace-Local-Review': '1',
        },
        body: JSON.stringify({ reason: '误报' }),
      },
    );
  });
});
