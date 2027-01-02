import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AnalysisCase } from '../api/cases';
import { caseOf, FakeCaseServer, onMessage, SAMPLE_MESSAGES, snapshotOf } from './fixtures';
import { caseSession, draftSession, dropSession, type CaseSession } from './session';

let server: FakeCaseServer;

afterEach(() => {
  vi.unstubAllGlobals();
  dropSession('c1');
});

async function open(item: AnalysisCase = caseOf()): Promise<CaseSession> {
  server = new FakeCaseServer(item);
  vi.stubGlobal('fetch', server.fetch);
  const session = caseSession('c1');
  session.load();
  await vi.waitFor(() => expect(session.store.getState().load).toBe('ready'));
  server.requests = [];
  return session;
}

const state = (session: CaseSession) => session.store.getState();
const verdicts = (session: CaseSession) =>
  state(session).view!.messages.map(({ verdict }) => verdict);
const settled = (session: CaseSession) =>
  vi.waitFor(() => expect(state(session).isSaving).toBe(false));
const sent = () =>
  server.requests.filter(({ line }) => line.endsWith('/decisions')).map(({ body }) => body);

describe('判断', () => {
  it('shows a judgement before the server answers, then keeps what the server says', async () => {
    const session = await open();
    expect(session.judge('m3', 'confirmed')).toBe(true);
    expect(state(session)).toMatchObject({
      isSaving: true,
      canUndo: true,
      toast: { label: '材料 3 已确认风险' },
    });
    expect(verdicts(session)[2]).toBe('confirmed');
    expect(state(session).view!.messages[2].judgedAt).toBeUndefined();

    await settled(session);
    expect(state(session).view!.messages[2].judgedAt).toBe(
      server.cases.get('c1')!.events.at(-1)!.at,
    );
    expect(state(session).record!.status).toBe('in_review');
  });

  it('counts three quick presses as three, sent one after another in order', async () => {
    const session = await open();
    let active = 0;
    let most = 0;
    vi.stubGlobal('fetch', async (...args: Parameters<typeof server.fetch>) => {
      most = Math.max(most, ++active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active -= 1;
      return server.fetch(...args);
    });
    session.judge('m3', 'confirmed');
    session.judge('m1', 'falseAlarm', 'evidence');
    session.judge('m5', 'confirmed');
    expect(state(session).view!.counts).toMatchObject({ open: 0, done: 3 });
    await settled(session);
    expect(most).toBe(1);
    expect(sent()).toEqual([
      { targetType: 'message', targetId: 'm3', decision: 'approved' },
      { targetType: 'message', targetId: 'm1', decision: 'rejected', reason: 'evidence' },
      { targetType: 'message', targetId: 'm5', decision: 'approved' },
    ]);
  });

  it('sends the two judgements for messages without a finding', async () => {
    const session = await open();
    session.judge('m2', 'missed');
    session.judge('m4', 'clear');
    await settled(session);
    expect(sent()).toMatchObject([
      { targetId: 'm2', decision: 'approved' },
      { targetId: 'm4', decision: 'rejected' },
    ]);
    expect(verdicts(session)).toEqual([undefined, 'missed', undefined, 'clear', undefined]);
  });

  it('refuses a judgement that does not fit, changes nothing, or is about an unknown message', async () => {
    const session = await open(
      caseOf(SAMPLE_MESSAGES, { reviewDecisions: [onMessage(3, 'rejected', { reason: 'slang' })] }),
    );
    expect(session.judge('m3', 'clear')).toBe(false);
    expect(session.judge('m2', 'confirmed')).toBe(false);
    expect(session.judge('nope', 'confirmed')).toBe(false);
    expect(session.judge('m3', 'falseAlarm', 'slang')).toBe(false);
    expect(session.judge('m3', 'falseAlarm', 'other')).toBe(true);
    await settled(session);
    expect(sent()).toHaveLength(1);
  });
});

describe('没存上', () => {
  it('takes back only the one that failed, says so, and still saves the later ones', async () => {
    const session = await open();
    server.failures = [null, { status: 500, detail: '服务器正忙，请稍后再试' }, null];
    session.judge('m3', 'confirmed');
    session.judge('m1', 'confirmed');
    session.judge('m5', 'confirmed');
    await settled(session);
    expect(verdicts(session)).toEqual([undefined, undefined, 'confirmed', undefined, 'confirmed']);
    expect(state(session).failed).toMatchObject([
      { what: '材料 1', why: '服务器正忙，请稍后再试' },
    ]);
    expect(session.undo()?.label).toBe('材料 5 已确认风险');
    expect(session.undo()?.label).toBe('材料 3 已确认风险');
    expect(session.undo()).toBeUndefined();
  });

  it('sends everything that failed again on retry', async () => {
    const session = await open();
    server.failures = ['offline', 'offline'];
    session.judge('m3', 'confirmed');
    session.judge('m1', 'falseAlarm', 'normal');
    await settled(session);
    expect(state(session).failed.map(({ what, why }) => [what, why])).toEqual([
      ['材料 3', '网络请求失败，请检查网络连接后重试'],
      ['材料 1', '网络请求失败，请检查网络连接后重试'],
    ]);
    expect(state(session)).toMatchObject({ canUndo: false, toast: null });

    session.retry();
    await settled(session);
    expect(state(session).failed).toEqual([]);
    expect(server.cases.get('c1')!.reviewDecisions).toMatchObject([
      { targetId: 'm3' },
      { targetId: 'm1', reason: 'normal' },
    ]);
  });

  it('drops the complaint once the same message is judged by hand', async () => {
    const session = await open();
    server.failures = ['offline'];
    session.judge('m3', 'confirmed');
    await settled(session);
    session.judge('m3', 'falseAlarm', 'other');
    expect(state(session).failed).toEqual([]);
  });

  it('keeps a later judgement of the same message, which then undoes to the one before the failure', async () => {
    const session = await open();
    server.failures = ['offline'];
    session.judge('m3', 'confirmed');
    session.judge('m3', 'falseAlarm', 'other');
    await settled(session);
    expect(verdicts(session)[2]).toBe('falseAlarm');
    session.undo();
    await settled(session);
    expect(verdicts(session)[2]).toBeUndefined();
  });

  it('does not send an undo of something that never got saved', async () => {
    const session = await open();
    server.failures = ['offline'];
    session.judge('m3', 'confirmed');
    session.undo();
    await settled(session);
    expect(server.writes).toHaveLength(1);
    expect(verdicts(session)[2]).toBeUndefined();
  });

  it('reads the case again when it was closed somewhere else', async () => {
    const session = await open();
    server.cases.set('c1', { ...caseOf(), status: 'closed', closedAt: '2026-06-02T00:00:00Z' });
    session.judge('m3', 'confirmed');
    await vi.waitFor(() => expect(state(session).record!.status).toBe('closed'));
    expect(state(session).failed).toMatchObject([
      { what: '材料 3', why: '已结案，重新打开才能改' },
    ]);
    expect(verdicts(session)[2]).toBeUndefined();
  });

  it('becomes a missing case when it was deleted somewhere else', async () => {
    const session = await open();
    server.cases.clear();
    session.judge('m3', 'confirmed');
    session.judge('m1', 'confirmed');
    await vi.waitFor(() =>
      expect(state(session)).toMatchObject({ load: 'missing', record: null, isSaving: false }),
    );
  });
});

describe('撤销', () => {
  it('withdraws a first judgement and restores an earlier one, reason included', async () => {
    const session = await open(
      caseOf(SAMPLE_MESSAGES, {
        reviewDecisions: [onMessage(1, 'rejected', { reason: 'evidence' })],
      }),
    );
    session.judge('m3', 'confirmed');
    session.judge('m1', 'confirmed');
    await settled(session);
    server.requests = [];

    expect(session.undo()).toMatchObject({ target: { targetType: 'message', targetId: 'm1' } });
    expect(session.undo()).toMatchObject({ target: { targetType: 'message', targetId: 'm3' } });
    expect(state(session)).toMatchObject({ canUndo: false, toast: null });
    await settled(session);
    expect(sent()).toEqual([
      { targetType: 'message', targetId: 'm1', decision: 'rejected', reason: 'evidence' },
      { targetType: 'message', targetId: 'm3', decision: 'withdrawn' },
    ]);
  });

  it('falls back to the old per-risk decisions of an old case', async () => {
    const session = await open(
      caseOf(SAMPLE_MESSAGES, {
        reviewDecisions: [{ targetType: 'risk', targetId: 'm3-risk1', decision: 'approved' }],
      }),
    );
    session.judge('m3', 'falseAlarm', 'other');
    session.undo();
    await settled(session);
    expect(verdicts(session)[2]).toBe('confirmed');
  });

  it('can be done again when the undo itself was not saved', async () => {
    const session = await open();
    session.judge('m3', 'confirmed');
    await settled(session);
    server.failures = ['offline'];
    session.undo();
    session.judge('m1', 'confirmed');
    await settled(session);
    expect(verdicts(session).slice(0, 3)).toEqual(['confirmed', undefined, 'confirmed']);
    expect(state(session).failed).toMatchObject([{ what: '撤销材料 3' }]);
    session.retry();
    expect(verdicts(session).slice(0, 3)).toEqual(['confirmed', undefined, undefined]);
    expect(session.undo()?.label).toBe('材料 1 已确认风险');
  });
});

describe('后来又改了同一处', () => {
  const BUSY = { status: 500, detail: '服务器正忙' };

  it('does not complain about a judgement that was changed before it failed', async () => {
    const session = await open();
    server.failures = [BUSY];
    session.judge('m3', 'confirmed');
    session.judge('m3', 'falseAlarm', 'normal');
    await settled(session);
    expect(state(session).failed).toEqual([]);
    session.retry();
    await settled(session);
    expect(verdicts(session)[2]).toBe('falseAlarm');
    expect(server.cases.get('c1')!.reviewDecisions).toMatchObject([
      { targetId: 'm3', decision: 'rejected', reason: 'normal' },
    ]);
  });

  it('does not put an object back that was removed again meanwhile', async () => {
    const session = await open();
    session.removeEntity('entity-wx_****abc');
    await settled(session);
    server.failures = [BUSY];
    session.restoreEntity('entity-wx_****abc');
    session.removeEntity('entity-wx_****abc');
    await settled(session);
    session.retry();
    await settled(session);
    expect(state(session).failed).toEqual([]);
    expect(server.cases.get('c1')!.reviewDecisions).toMatchObject([
      { targetType: 'entity', decision: 'rejected' },
    ]);
  });

  it('does not bring an older name back', async () => {
    const session = await open();
    server.failures = [BUSY];
    session.rename('旧名字');
    session.rename('新名字');
    await settled(session);
    session.retry();
    await settled(session);
    expect(state(session).failed).toEqual([]);
    expect(server.cases.get('c1')!.title).toBe('新名字');
  });

  it('still complains, and retries the later one, when that one fails as well', async () => {
    const session = await open();
    server.failures = [BUSY, 'offline'];
    session.judge('m3', 'confirmed');
    session.judge('m3', 'falseAlarm', 'other');
    await settled(session);
    expect(state(session).failed).toMatchObject([
      { what: '材料 3', why: '网络请求失败，请检查网络连接后重试' },
    ]);
    session.retry();
    await settled(session);
    expect(verdicts(session)[2]).toBe('falseAlarm');
  });

  it('says nothing about a judgement that was already taken back', async () => {
    const session = await open();
    server.failures = [BUSY];
    session.judge('m3', 'confirmed');
    session.undo();
    await settled(session);
    expect(state(session)).toMatchObject({ failed: [], canUndo: false });
    expect(verdicts(session)[2]).toBeUndefined();
  });

  it('cannot undo a step that was taken back together with an earlier one', async () => {
    const session = await open();
    session.judge('m3', 'confirmed');
    session.judge('m3', 'falseAlarm', 'other');
    await settled(session);
    server.failures = [BUSY];
    session.undo();
    session.undo();
    await settled(session);
    expect(verdicts(session)[2]).toBeUndefined();
    expect(state(session)).toMatchObject({ failed: [], canUndo: false });
  });
});

describe('撤销没存上，又重新判了同一条', () => {
  async function judgeAfterFailedUndo() {
    const session = await open();
    session.judge('m3', 'confirmed');
    await settled(session);
    server.failures = ['offline'];
    session.undo();
    session.judge('m3', 'falseAlarm', 'other');
    await settled(session);
    return session;
  }

  it('goes back to what the server still has', async () => {
    const session = await judgeAfterFailedUndo();
    expect(verdicts(session)[2]).toBe('falseAlarm');
    session.undo();
    expect(verdicts(session)[2]).toBe('confirmed');
  });

  it('does not let a retry of the old undo wipe out the newer judgement', async () => {
    const session = await judgeAfterFailedUndo();
    session.retry();
    await settled(session);
    expect(verdicts(session)[2]).toBe('falseAlarm');
    expect(state(session).failed).toEqual([]);
  });
});

describe('对象', () => {
  it('removes an object, puts it back, and can undo either', async () => {
    const session = await open();
    const isRemoved = () =>
      state(session).view!.entities.find(({ name }) => name === 'wx_****abc')!.isRemoved;
    expect(session.removeEntity('entity-wx_****abc')).toBe(true);
    expect(session.removeEntity('entity-wx_****abc')).toBe(false);
    expect(state(session).toast?.label).toBe('去掉了 wx_****abc');
    expect(session.restoreEntity('entity-wx_****abc')).toBe(true);
    expect(isRemoved()).toBe(false);
    session.undo();
    expect(isRemoved()).toBe(true);
    await settled(session);
    expect(sent()).toMatchObject([
      { targetType: 'entity', decision: 'rejected' },
      { targetType: 'entity', decision: 'withdrawn' },
      { targetType: 'entity', decision: 'rejected' },
    ]);
  });

  it('keeps an object that an old case had corrected, when its removal is undone', async () => {
    const session = await open(
      caseOf(SAMPLE_MESSAGES, {
        reviewDecisions: [
          { targetType: 'entity', targetId: 'entity-wx_****abc', decision: 'corrected' },
        ],
      }),
    );
    const isRemoved = () =>
      state(session).view!.entities.find(({ name }) => name === 'wx_****abc')!.isRemoved;
    expect(session.removeEntity('entity-wx_****abc')).toBe(true);
    session.undo();
    expect(isRemoved()).toBe(false);
    await settled(session);
    expect(isRemoved()).toBe(false);
  });
});

describe('结案和改名', () => {
  it('closes only when nothing is open, and then refuses every change until reopened', async () => {
    const session = await open();
    expect(session.close()).toBe(false);
    for (const id of ['m3', 'm1', 'm5']) session.judge(id, 'confirmed');
    expect(session.close()).toBe(true);
    expect(state(session)).toMatchObject({
      canUndo: false,
      toast: null,
      record: { status: 'closed', closedAt: null },
    });

    const refused = [
      session.judge('m2', 'missed'),
      session.judge('m3', 'falseAlarm', 'other'),
      session.removeEntity('entity-wx_****abc'),
      session.rename('新的'),
      session.close(),
    ];
    expect(refused).toEqual([false, false, false, false, false]);
    expect(session.undo()).toBeUndefined();
    await settled(session);
    expect(server.writes.at(-1)).toBe('POST /api/cases/c1/close');
    expect(state(session).record!.closedAt).not.toBeNull();

    expect(session.reopen()).toBe(true);
    expect(session.reopen()).toBe(false);
    expect(state(session).canUndo).toBe(true);
    expect(session.undo()?.label).toBe('材料 5 已确认风险');
    await settled(session);
    expect(state(session).record).toMatchObject({ status: 'in_review', closedAt: null });
  });

  it('opens again when the server would not close it, with the reason', async () => {
    const session = await open(caseOf([{ text: '甲' }]));
    server.failures = [{ status: 409, detail: '还有 1 条没判，判完才能结案' }];
    session.close();
    await settled(session);
    expect(state(session).record!.status).toBe('new');
    expect(state(session).failed).toMatchObject([
      { what: '结案', why: '还有 1 条没判，判完才能结案' },
    ]);
  });

  it('renames, ignoring blank and unchanged titles', async () => {
    const session = await open();
    expect([session.rename('  '), session.rename('学习群引流')]).toEqual([false, false]);
    expect(session.rename('  福利群 ')).toBe(true);
    await settled(session);
    expect(server.requests.at(-1)).toEqual({
      line: 'PATCH /api/cases/c1',
      body: { title: '福利群' },
    });
    expect(state(session).record!.title).toBe('福利群');
  });
});

describe('提示', () => {
  it('forgets what was not saved before the case was closed elsewhere, once it is opened again', async () => {
    const session = await open();
    server.cases.set(
      'c1',
      caseOf(SAMPLE_MESSAGES, { status: 'closed', closedAt: '2026-06-02T00:00:00Z' }),
    );
    session.judge('m3', 'confirmed');
    await vi.waitFor(() => expect(state(session).record!.status).toBe('closed'));
    expect(state(session).failed).toMatchObject([{ what: '材料 3' }]);

    session.reopen();
    await settled(session);
    expect(state(session)).toMatchObject({ failed: [], record: { status: 'in_review' } });
    expect(verdicts(session)[2]).toBeUndefined();
  });

  it('forgets that closing failed once the case turns out to be closed elsewhere', async () => {
    const session = await open(caseOf([{ text: '甲' }]));
    server.failures = ['offline'];
    session.close();
    await settled(session);
    expect(state(session).failed).toMatchObject([{ what: '结案' }]);

    server.cases.set('c1', caseOf([{ text: '甲' }], { status: 'closed' }));
    session.load();
    await vi.waitFor(() => expect(state(session).record!.status).toBe('closed'));
    expect(state(session).failed).toEqual([]);
  });

  it('forgets that refreshing failed once something has been saved', async () => {
    const session = await open();
    server.failures = ['offline'];
    session.load();
    await vi.waitFor(() => expect(state(session).loadError).not.toBeNull());
    session.judge('m3', 'confirmed');
    await settled(session);
    expect(state(session).loadError).toBeNull();
  });

  it('asks before the page is closed only while something is still being saved', async () => {
    const leave = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    const session = await open();
    expect(leave()).toBe(true);
    session.judge('m3', 'confirmed');
    expect(leave()).toBe(false);
    await settled(session);
    expect(leave()).toBe(true);
  });

  it('cuts a long name between characters, never through an emoji', async () => {
    const session = await open();
    session.rename(`${'案'.repeat(119)}😀😀`);
    await settled(session);
    expect(state(session).record!.title).toBe(`${'案'.repeat(119)}😀`);
  });
});

describe('打开', () => {
  it('shows what is known when a case is opened again, then refreshes it', async () => {
    await open();
    server.cases.set('c1', caseOf(SAMPLE_MESSAGES, { title: '别处改的名字' }));
    const again = caseSession('c1');
    again.load();
    expect(state(again)).toMatchObject({ load: 'ready', record: { title: '学习群引流' } });
    await vi.waitFor(() => expect(state(again).record!.title).toBe('别处改的名字'));
  });

  it('never shows a stale reading over a judgement made meanwhile', async () => {
    const session = await open();
    session.load();
    session.judge('m3', 'confirmed');
    await settled(session);
    expect(server.requests.map(({ line }) => line)).toEqual([
      'GET /api/cases/c1',
      'POST /api/cases/c1/decisions',
    ]);
    expect(verdicts(session)[2]).toBe('confirmed');
  });

  it('keeps showing the case when a refresh fails, and says so', async () => {
    const session = await open();
    server.failures = ['offline'];
    session.load();
    await vi.waitFor(() =>
      expect(state(session).loadError).toBe('网络请求失败，请检查网络连接后重试'),
    );
    expect(state(session)).toMatchObject({ load: 'ready', record: { title: '学习群引流' } });
  });

  it('tells a case that is not there from one that could not be read', async () => {
    server = new FakeCaseServer();
    server.failures = [{ status: 500, detail: '数据库打不开' }];
    vi.stubGlobal('fetch', server.fetch);
    const session = caseSession('c1');
    session.load();
    await vi.waitFor(() =>
      expect(state(session)).toMatchObject({ load: 'failed', loadError: '数据库打不开' }),
    );
    session.load();
    await vi.waitFor(() => expect(state(session)).toMatchObject({ load: 'missing', record: null }));
  });
});

it('shows a draft but never changes or sends anything', () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const draft = draftSession({
    title: '诈骗引流',
    snapshot: snapshotOf(SAMPLE_MESSAGES),
    problem: '',
  });
  draft.load();
  expect(state(draft)).toMatchObject({ load: 'ready', record: { id: 'draft', title: '诈骗引流' } });
  expect([
    draft.judge('m3', 'confirmed'),
    draft.removeEntity('entity-wx_****abc'),
    draft.rename('新的'),
    draft.close(),
    draft.reopen(),
  ]).toEqual([false, false, false, false, false]);
  expect(fetch).not.toHaveBeenCalled();
});
