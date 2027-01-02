import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BrowserRouter, Link, Route, Routes, useNavigate, useSearchParams } from 'react-router-dom';
import type { AnalysisCase } from '../../api/cases';
import { nextAfter } from '../../case/buildCase';
import CaseToast from '../../case/CaseToast';
import {
  caseOf,
  FakeCaseServer,
  onMessage,
  SAMPLE_MESSAGES,
  snapshotOf,
  forgetAll,
} from '../../case/fixtures';
import { dropSession } from '../../case/session';
import { useCase } from '../../case/useCase';
import { useShortcuts } from '../../components/KeyHint/useShortcuts';
import { routes } from '../../routes';
import { useAnalysisStore } from '../../store/analysisStore';
import CasePage from './index';

let server: FakeCaseServer;

beforeEach(() => {
  forgetAll();
  serve(caseOf());
});
afterEach(() => {
  ['c1', 'c2', 'new1', 'none'].forEach(dropSession);
  vi.unstubAllGlobals();
});

function serve(...cases: AnalysisCase[]) {
  server = new FakeCaseServer(...cases);
  vi.stubGlobal('fetch', server.fetch);
}

/** 最小的研判页：看 ?m= 那一条，按 1 确认并跳到下一条 */
function Work() {
  const { caseId, view, judge, lockedNote, record } = useCase();
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const n = Number(search.get('m') ?? view.queue[0]?.n);
  const look = search.get('view') === 'list' ? 'list' : undefined;
  useShortcuts({
    1: () => {
      if (judge(view.messages[n - 1].id, 'confirmed'))
        navigate(routes.work(caseId, { m: nextAfter(view, n)?.n, view: look }), { replace: true });
    },
  });
  return (
    <div>
      <h1>{record.title}</h1>
      <p>正在看 {n}</p>
      <p>
        已处理 {view.counts.done} / {view.counts.risky}
      </p>
      <button type="button" disabled={lockedNote !== null}>
        确认风险
      </button>
      {lockedNote ? <p>{lockedNote}</p> : null}
      <Link to={routes.actions(caseId)}>去处置</Link>
      <input aria-label="搜索" />
      <CaseToast />
    </div>
  );
}

function Actions() {
  const { view, removeEntity } = useCase();
  const [entity] = view.entities;
  return (
    <div>
      <h1>处置页</h1>
      <button type="button" onClick={() => removeEntity(entity.id)}>
        去掉
      </button>
      <p>{entity.isRemoved ? '已去掉' : '没去掉'}</p>
      <CaseToast />
    </div>
  );
}

function open(path: string) {
  window.history.replaceState(null, '', path);
  return render(
    <BrowserRouter useTransitions={false}>
      <nav>
        <Link to="/cases">列表</Link>
        <Link to="/cases/c1">回案件</Link>
      </nav>
      <Routes>
        <Route path="cases" element={<h1>案件列表</h1>} />
        <Route path="cases/:caseId" element={<CasePage />}>
          <Route index element={<Work />} />
          <Route path="actions" element={<Actions />} />
          <Route path="report" element={<h1>报告页</h1>} />
        </Route>
      </Routes>
    </BrowserRouter>,
  );
}

const press = (key: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init });
const address = () => window.location.pathname + window.location.search;
const isSaved = (count: number) => waitFor(() => expect(server.writes).toHaveLength(count));

describe('打开案件', () => {
  it('says it is loading, then shows the page and remembers the case', async () => {
    open('/cases/c1');
    expect(screen.getByRole('status')).toHaveTextContent('正在打开案件…');
    expect(await screen.findByRole('heading', { name: '学习群引流' })).toBeInTheDocument();
    expect(useAnalysisStore.getState().currentCaseId).toBe('c1');
  });

  it('shows one and the same empty page for a case that is not there or not yours', async () => {
    useAnalysisStore.getState().openCase('none');
    open('/cases/none/report');
    expect(await screen.findByRole('heading', { name: '没有这个案件' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '看案件列表' })).toHaveAttribute('href', '/cases');
    expect(screen.queryByText('报告页')).toBeNull();
    expect(useAnalysisStore.getState().currentCaseId).toBeNull();
  });

  it('offers a retry when the case could not be read', async () => {
    server.failures = ['offline'];
    open('/cases/c1');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('案件没有读出来。网络请求失败，请检查网络连接后重试');
    fireEvent.click(within(alert).getByRole('button', { name: '重试' }));
    expect(await screen.findByRole('heading', { name: '学习群引流' })).toBeInTheDocument();
  });

  it('shows what is known at once when the case is opened again, then the fresh version', async () => {
    open('/cases/c1');
    await screen.findByRole('heading', { name: '学习群引流' });
    fireEvent.click(screen.getByRole('link', { name: '列表' }));
    server.cases.set('c1', caseOf(SAMPLE_MESSAGES, { title: '别处改的名字' }));
    fireEvent.click(screen.getByRole('link', { name: '回案件' }));
    expect(screen.getByRole('heading', { name: '学习群引流' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: '别处改的名字' })).toBeInTheDocument();
  });

  it('keeps the known content and says so when refreshing fails', async () => {
    const { unmount } = open('/cases/c1');
    await screen.findByRole('heading', { name: '学习群引流' });
    unmount();
    server.failures = ['offline'];
    open('/cases/c1');
    expect(await screen.findByRole('alert')).toHaveTextContent('没能刷新，看到的是之前的内容。');
    expect(screen.getByRole('heading', { name: '学习群引流' })).toBeInTheDocument();
  });

  it('tells the pages why a closed case cannot be changed', async () => {
    serve(caseOf([], { status: 'closed', closedAt: '2026-06-01T00:00:00Z' }));
    open('/cases/c1');
    expect(await screen.findByText('已结案，重新打开才能改')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '确认风险' })).toBeDisabled();
  });
});

describe('快捷键', () => {
  it('judges three different messages on three quick presses', async () => {
    open('/cases/c1');
    await screen.findByText('正在看 3');
    press('1');
    press('1');
    press('1');
    expect(screen.getByText('已处理 3 / 3')).toBeInTheDocument();
    await isSaved(3);
    expect(server.cases.get('c1')!.reviewDecisions.map(({ targetId }) => targetId)).toEqual([
      'm3',
      'm1',
      'm5',
    ]);
  });

  it('takes the last step back with Z and returns to that message', async () => {
    open('/cases/c1');
    await screen.findByText('正在看 3');
    press('1');
    expect(screen.getByText('材料 3 已确认风险')).toBeInTheDocument();
    expect(address()).toBe('/cases/c1?m=1');
    press('z');
    expect(screen.getByText('正在看 3')).toBeInTheDocument();
    expect(screen.getByText('已处理 0 / 3')).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
    await isSaved(2);
  });

  it('can undo after a visit to other pages, and comes back to the message', async () => {
    open('/cases/c1');
    await screen.findByText('正在看 3');
    press('1');
    fireEvent.click(screen.getByRole('link', { name: '列表' }));
    press('z');
    expect(screen.getByRole('heading', { name: '案件列表' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: '回案件' }));
    fireEvent.click(screen.getByRole('link', { name: '去处置' }));
    expect(screen.queryByText('材料 3 已确认风险')).toBeNull();
    press('z');
    expect(address()).toBe('/cases/c1?m=3');
    expect(screen.getByText('已处理 0 / 3')).toBeInTheDocument();
    await isSaved(2);
  });

  it('keeps the list view when undoing from it', async () => {
    open('/cases/c1?m=3&view=list');
    await screen.findByText('正在看 3');
    press('1');
    expect(address()).toBe('/cases/c1?m=1&view=list');
    press('z');
    expect(address()).toBe('/cases/c1?m=3&view=list');
    await isSaved(2);
  });

  it('undoes a removed object from any page and shows it', async () => {
    open('/cases/c1/actions');
    fireEvent.click(await screen.findByRole('button', { name: '去掉' }));
    expect(screen.getByText('已去掉')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: '回案件' }));
    press('z');
    expect(screen.getByRole('heading', { name: '处置页' })).toBeInTheDocument();
    expect(screen.getByText('没去掉')).toBeInTheDocument();
    await isSaved(2);
  });

  it('stays on the page when the address ends with a slash', async () => {
    open('/cases/c1/?m=3&view=list');
    await screen.findByText('正在看 3');
    press('1');
    act(() => {
      window.history.replaceState(null, '', '/cases/c1/?m=1&view=list');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    press('z');
    expect(address()).toBe('/cases/c1?m=3&view=list');
    await isSaved(2);
  });

  it('leaves Z alone while typing', async () => {
    open('/cases/c1');
    await screen.findByText('正在看 3');
    press('1');
    screen.getByRole('textbox', { name: '搜索' }).focus();
    press('z');
    expect(screen.getByText('已处理 1 / 3')).toBeInTheDocument();
    await isSaved(1);
  });
});

describe('没存上', () => {
  it('names the message that was not saved, rolls it back, and saves it on retry', async () => {
    open('/cases/c1');
    await screen.findByText('正在看 3');
    server.failures = [{ status: 500, detail: '服务器正忙' }];
    press('1');
    press('1');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('没存上：材料 3。服务器正忙');
    expect(screen.getByText('已处理 1 / 3')).toBeInTheDocument();

    fireEvent.click(within(alert).getByRole('button', { name: '重试' }));
    expect(screen.getByText('已处理 2 / 3')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    await isSaved(3);
  });

  it('offers to open the case again when it was closed in another tab, since a retry cannot work', async () => {
    open('/cases/c1');
    await screen.findByText('正在看 3');
    const closed = caseOf(SAMPLE_MESSAGES, { status: 'closed', closedAt: '2026-06-02T00:00:00Z' });
    server.cases.set('c1', closed);
    press('1');
    const again = await screen.findByRole('button', { name: '重新打开' });
    expect(screen.getByRole('alert')).toHaveTextContent('没存上：材料 3。已结案，重新打开才能改');
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull();
    expect(screen.getByRole('button', { name: '确认风险' })).toBeDisabled();

    fireEvent.click(again);
    await waitFor(() => expect(server.cases.get('c1')!.status).toBe('in_review'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: '确认风险' })).toBeEnabled();
  });

  it('reads the case again when its tab comes back to the front', async () => {
    open('/cases/c1');
    await screen.findByText('已处理 0 / 3');
    server.cases.set(
      'c1',
      caseOf(SAMPLE_MESSAGES, { reviewDecisions: [onMessage(3, 'approved')] }),
    );
    fireEvent(document, new Event('visibilitychange'));
    expect(await screen.findByText('已处理 1 / 3')).toBeInTheDocument();
  });
});

describe('没存成案件的分析', () => {
  beforeEach(() => {
    serve();
    useAnalysisStore
      .getState()
      .keepDraft(
        { title: '诈骗引流', snapshot: snapshotOf(SAMPLE_MESSAGES), problem: '连不上服务器' },
        { texts: ['原文'] },
      );
  });

  it('can be read but not judged', async () => {
    open('/cases/draft');
    expect(screen.getByRole('heading', { name: '诈骗引流' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('没存上，存好才能判。连不上服务器');
    press('1');
    expect(screen.getByText('已处理 0 / 3')).toBeInTheDocument();
    expect(server.requests).toEqual([]);
  });

  it('becomes a real case on retry, staying on the same page and keeping the originals', async () => {
    open('/cases/draft?m=5&view=list');
    server.failures = ['offline'];
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByText(/网络请求失败/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    await waitFor(() => expect(address()).toBe('/cases/new1?m=5&view=list'));
    expect(await screen.findByText('正在看 5')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(useAnalysisStore.getState()).toMatchObject({
      currentCaseId: 'new1',
      draft: null,
      originals: { caseId: 'new1', texts: ['原文'] },
    });
    expect(JSON.stringify(server.requests)).not.toContain('原文');
  });

  /** 让存草稿的请求先停住，回来的函数放它过去 */
  function holdSaving(): () => void {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal('fetch', async (...args: Parameters<typeof server.fetch>) => {
      await held;
      return server.fetch(...args);
    });
    return release;
  }

  it('follows to the page the reader went on to while it was being saved', async () => {
    const release = holdSaving();
    open('/cases/draft');
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    fireEvent.click(screen.getByRole('link', { name: '去处置' }));
    release();
    await waitFor(() => expect(address()).toBe('/cases/new1/actions'));
  });

  it('does not pull the reader back from another page', async () => {
    const release = holdSaving();
    open('/cases/draft');
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    fireEvent.click(screen.getByRole('link', { name: '列表' }));
    release();
    await waitFor(() =>
      expect(useAnalysisStore.getState()).toMatchObject({ currentCaseId: 'new1', draft: null }),
    );
    expect(address()).toBe('/cases');
  });

  it('does not touch a newer draft', async () => {
    const release = holdSaving();
    open('/cases/draft');
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    const newer = {
      title: '后来的一批',
      snapshot: snapshotOf([{ text: '乙' }]),
      problem: '连不上服务器',
    };
    act(() => useAnalysisStore.getState().keepDraft(newer, { texts: [] }));
    release();
    await waitFor(() => expect(server.cases.size).toBe(1));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve));
    });
    expect(address()).toBe('/cases/draft');
    expect(useAnalysisStore.getState().draft).toBe(newer);
    expect(screen.getByRole('heading', { name: '后来的一批' })).toBeInTheDocument();
  });

  it('is an empty page once the draft is gone', () => {
    forgetAll();
    open('/cases/draft');
    expect(screen.getByRole('heading', { name: '没有这个案件' })).toBeInTheDocument();
  });
});

it('keeps two cases apart when going from one to the other', async () => {
  serve(
    caseOf(SAMPLE_MESSAGES, { reviewDecisions: [onMessage(3, 'approved')] }),
    caseOf([{ text: '甲', risks: [{ riskLevel: 'high' }] }], { id: 'c2', title: '第二个' }),
  );
  open('/cases/c2');
  expect(await screen.findByText('已处理 0 / 1')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('link', { name: '回案件' }));
  expect(await screen.findByText('已处理 1 / 3')).toBeInTheDocument();
  expect(screen.queryByText('第二个')).toBeNull();
});
