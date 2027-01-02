import { afterEach, describe, expect, it, vi } from 'vitest';
import { snapshotOf } from '../case/fixtures';
import {
  closeCase,
  createCase,
  decideCase,
  deleteCase,
  getCase,
  listCases,
  renameCase,
  reopenCase,
} from './cases';
import { ApiError } from './request';

afterEach(() => vi.unstubAllGlobals());

function answer(body: unknown, status = 200) {
  const fetch = vi.fn().mockResolvedValue(Response.json(body, { status }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: ApiError) => ({ message: error.message, status: error.status }),
  );

describe('案件接口', () => {
  const snapshot = { ...snapshotOf([{ text: '甲' }]), messageTimes: [null] };
  const calls: Array<
    [
      name: string,
      call: () => Promise<unknown>,
      method: string | undefined,
      path: string,
      body?: unknown,
    ]
  > = [
    ['lists', listCases, undefined, '/api/cases'],
    [
      'creates',
      () => createCase('标题', snapshot),
      'POST',
      '/api/cases',
      { title: '标题', analysisSnapshot: snapshot },
    ],
    ['reads', () => getCase('a/b'), undefined, '/api/cases/a%2Fb'],
    ['renames', () => renameCase('c1', '新名'), 'PATCH', '/api/cases/c1', { title: '新名' }],
    [
      'judges',
      () =>
        decideCase('c1', {
          targetType: 'message',
          targetId: 'm1',
          decision: 'rejected',
          reason: 'slang',
        }),
      'POST',
      '/api/cases/c1/decisions',
      { targetType: 'message', targetId: 'm1', decision: 'rejected', reason: 'slang' },
    ],
    ['closes', () => closeCase('c1'), 'POST', '/api/cases/c1/close'],
    ['reopens', () => reopenCase('c1'), 'POST', '/api/cases/c1/reopen'],
    ['deletes', () => deleteCase('c1'), 'DELETE', '/api/cases/c1'],
  ];

  it.each(calls)('%s with the visitor cookie', async (_, call, method, path, body) => {
    const fetch = answer({ ok: true, data: { id: 'c1' }, error: null });
    await expect(call()).resolves.toEqual({ id: 'c1' });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(path);
    expect(init.credentials).toBe('include');
    expect(init.method).toBe(method);
    expect(init.body && JSON.parse(init.body)).toEqual(body);
  });
});

describe('报错', () => {
  it('passes on what the server says in Chinese, with the status', async () => {
    answer({ detail: '还有 2 条没判，判完才能结案' }, 409);
    expect(await failure(closeCase('c1'))).toEqual({
      message: '还有 2 条没判，判完才能结案',
      status: 409,
    });
    answer({ ok: false, data: null, error: { code: 'X', message: '内容太大' } }, 413);
    expect(await failure(listCases())).toEqual({ message: '内容太大', status: 413 });
  });

  it('does not show English or structured details to people', async () => {
    answer({ detail: 'Not Found' }, 404);
    expect(await failure(getCase('c1'))).toEqual({ message: '案件请求失败（404）', status: 404 });
    answer({ detail: [{ msg: '字段不对' }] }, 422);
    expect(await failure(getCase('c1'))).toEqual({ message: '案件请求失败（422）', status: 422 });
  });

  it('uses status 0 when the server cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    expect(await failure(listCases())).toEqual({
      message: '网络请求失败，请检查网络连接后重试',
      status: 0,
    });
  });

  it('tells a page that is not JSON from a refused request', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>')));
    expect((await failure(listCases()))?.message).toBe('案件结果解析失败，请稍后重试');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>', { status: 502 })));
    expect(await failure(listCases())).toEqual({ message: '案件请求失败（502）', status: 502 });
    answer({ ok: false, data: null, error: null });
    expect((await failure(listCases()))?.message).toBe('案件请求失败，请稍后重试');
  });
});
