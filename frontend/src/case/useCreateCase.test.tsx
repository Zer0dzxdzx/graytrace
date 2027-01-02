import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { refreshNewWords } from '../layouts/AppLayout/newWords';
import { heldAnalysis, startFakeServer } from '../pages/Import/fakeAnalysis';
import { routes } from '../routes';
import { useAnalysisStore } from '../store/analysisStore';
import { useCreateCase, type Batch } from './useCreateCase';

vi.mock('../api/analyze');
vi.mock('../layouts/AppLayout/newWords');
vi.mock('../pages/lazy', () => ({ WorkPage: { preload: async () => undefined } }));

let fake: ReturnType<typeof startFakeServer>;
beforeEach(() => {
  fake = startFakeServer();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const openPage = () =>
  renderHook(() => ({ ...useCreateCase(), path: useLocation().pathname, go: useNavigate() }), {
    wrapper: ({ children }) => <MemoryRouter initialEntries={['/import']}>{children}</MemoryRouter>,
  });

const batchOf = (...contents: string[]): Batch => ({
  items: contents.map((content) => ({ content, sourceType: 'simulated' })),
});
const savedSnapshot = () => [...fake.server.cases.values()][0].analysisSnapshot;

describe('useCreateCase', () => {
  it('analyzes, saves the case, keeps the raw text in this tab only, and opens the case', async () => {
    const { result } = openPage();
    await act(async () =>
      expect(await result.current.start(batchOf('加 wx_demo7788 进群'))).toBe(true),
    );

    expect(result.current.path).toBe(routes.work('new1'));
    expect(useAnalysisStore.getState()).toMatchObject({
      currentCaseId: 'new1',
      originals: { caseId: 'new1', texts: ['加 wx_demo7788 进群'] },
    });
    expect(JSON.stringify(fake.server.requests)).not.toContain('wx_demo7788');
    expect(refreshNewWords).toHaveBeenCalled();
  });

  it('runs one batch at a time, however often it is started', async () => {
    const held = heldAnalysis();
    fake.analyze.mockImplementation(held.run);
    const { result } = openPage();
    await act(async () => {
      const first = result.current.start(batchOf('第一批'));
      expect(await result.current.start(batchOf('第二批'))).toBe(false);
      held.resolve();
      expect(await first).toBe(true);
    });
    expect(fake.analyze).toHaveBeenCalledOnce();
    expect(fake.server.cases.size).toBe(1);
  });

  it('lines up times, origins and boxes with the messages that are left after duplicates are taken out', async () => {
    const box = (y: number) => ({ x: 0, y, width: 10, height: 10 });
    const { result } = openPage();
    await act(() =>
      result.current.start({
        items: [
          {
            content: '今晚开奖',
            sourceType: 'simulated',
            createdAt: '2026-05-21T09:00:00Z',
            origin: '截图第 1 条',
            box: box(1),
          },
          {
            content: '今晚开奖',
            sourceType: 'simulated',
            createdAt: '2026-05-21T09:05:00Z',
            origin: '截图第 2 条',
            box: box(2),
          },
          { content: '怎么收费', sourceType: 'simulated', origin: '截图第 3 条', box: box(3) },
        ],
        picture: { url: 'blob:shot', width: 100, height: 200 },
      }),
    );
    expect(savedSnapshot()).toMatchObject({
      messageTimes: ['2026-05-21T09:00:00.000Z', null],
      messageOrigins: ['截图第 1 条', '截图第 3 条'],
    });
    expect(useAnalysisStore.getState().originals?.picture).toEqual({
      url: 'blob:shot',
      width: 100,
      height: 200,
      boxes: [box(1), box(3)],
    });
  });

  it('never mixes up two messages that look the same once their numbers are covered', async () => {
    const box = (y: number) => ({ x: 0, y, width: 10, height: 10 });
    const at = (i: number, account: string) => ({
      content: `老师带单稳赚，加微信 ${account} 进群`,
      sourceType: 'simulated' as const,
      createdAt: `2026-05-0${i}T09:00:00Z`,
      origin: `截图第 ${i} 条`,
      box: box(i),
    });
    const { result } = openPage();
    await act(() =>
      result.current.start({
        items: [at(1, 'wx_demoaa01'), at(2, 'wx_demoaa01'), at(3, 'wx_demobb02')],
        picture: { url: 'blob:shot', width: 100, height: 200 },
      }),
    );
    const { originals } = useAnalysisStore.getState();
    expect(originals?.texts[1]).toContain('wx_demobb02');
    expect(originals?.picture?.boxes).toEqual([box(1), box(3)]);
    expect(savedSnapshot()).toMatchObject({
      materialNumbers: [1, 1, 2],
      messageTimes: ['2026-05-01T09:00:00.000Z', '2026-05-03T09:00:00.000Z'],
      messageOrigins: ['截图第 1 条', '截图第 3 条'],
    });
  });

  it('lets go of the last screenshot once another case takes its place', async () => {
    const revoke = vi.fn();
    URL.revokeObjectURL = revoke;
    const { result } = openPage();
    const picture = { url: 'blob:first', width: 100, height: 200 };
    await act(() => result.current.start({ ...batchOf('第一批'), picture }));
    expect(revoke).not.toHaveBeenCalled();
    await act(() => result.current.start(batchOf('第二批')));
    expect(revoke.mock.calls).toEqual([['blob:first']]);
  });

  it('does not make up times or origins', async () => {
    const { result } = openPage();
    await act(() => result.current.start(batchOf('今晚开奖')));
    expect(fake.analyze.mock.calls[0][0][0].createdAt).toBeTruthy();
    expect(savedSnapshot().messageTimes).toBeUndefined();
    expect(savedSnapshot().messageOrigins).toBeUndefined();
  });

  it('keeps a draft when the analysis worked but the case was not saved', async () => {
    fake.server.failures = [{ status: 409, detail: '最多存 50 个案件，先删几个再存' }];
    const { result } = openPage();
    await act(() => result.current.start(batchOf('加 wx_demo7788 进群')));
    expect(result.current.path).toBe('/cases/draft');
    expect(useAnalysisStore.getState()).toMatchObject({
      draft: { problem: '最多存 50 个案件，先删几个再存' },
      originals: { texts: ['加 wx_demo7788 进群'] },
    });
  });

  it('says why it failed, on that page only, and leaves the earlier case alone', async () => {
    useAnalysisStore.getState().openCase('c1');
    fake.analyze.mockRejectedValueOnce(new Error('分析请求失败（500）'));
    const batch = batchOf('一条');
    const { result } = openPage();
    await act(async () => expect(await result.current.start(batch)).toBe(false));
    expect(result.current.failed).toMatchObject({ problem: '分析请求失败（500）', batch });
    expect(useAnalysisStore.getState().currentCaseId).toBe('c1');

    act(() => void result.current.go('/sources'));
    expect(result.current.failed).toBeNull();
    act(() => void result.current.go('/import'));
    await act(() => result.current.start(batch));
    expect(result.current.path).toBe(routes.work('new1'));
  });

  it('does not pull people back after they left the page', async () => {
    const held = heldAnalysis();
    fake.analyze.mockImplementation(held.run);
    const { result, unmount } = openPage();
    let done: Promise<boolean>;
    act(() => void (done = result.current.start(batchOf('一条'))));
    unmount();
    const other = openPage();
    // 在别的能分析的页面上，也看得到这一批还在跑
    expect(other.result.current.isBusy).toBe(true);
    other.unmount();
    held.resolve();
    await waitFor(() => expect(useAnalysisStore.getState().currentCaseId).toBe('new1'));
    await expect(done!).resolves.toBe(true);
  });

  it('only changes the page after a short wait, so quick runs do not flash', async () => {
    vi.useFakeTimers();
    const held = heldAnalysis();
    fake.analyze.mockImplementation(held.run);
    const { result } = openPage();
    let done: Promise<boolean>;
    act(() => void (done = result.current.start(batchOf('一条'))));
    expect(result.current).toMatchObject({ isBusy: true, running: null });
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(result.current.running?.items).toHaveLength(1);
    vi.useRealTimers();
    await act(async () => {
      held.resolve();
      await done;
    });
    expect(result.current).toMatchObject({ isBusy: false, running: null });
  });
});
