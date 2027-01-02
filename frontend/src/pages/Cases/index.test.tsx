import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BrowserRouter, Route, Routes, useLocation, useParams } from 'react-router-dom';
import type { AnalysisCase } from '../../api/cases';
import {
  caseOf,
  FakeCaseServer,
  onMessage,
  SAMPLE_MESSAGES,
  snapshotOf,
  forgetAll,
  WITH_FAILED,
} from '../../case/fixtures';
import { caseSession, dropSession } from '../../case/session';
import { useRun } from '../../case/useCreateCase';
import { routes } from '../../routes';
import { useAnalysisStore } from '../../store/analysisStore';
import CasesPage from './index';

let server: FakeCaseServer;

const at = (minute: number) => new Date(Date.UTC(2026, 4, 21, 9, minute)).toISOString();

/** 一条可疑都没有 */
const CALM = caseOf([{ text: '今天天气不错。' }], { id: 'calm', title: '闲聊', updatedAt: at(1) });
const JUDGED = caseOf(SAMPLE_MESSAGES, {
  id: 'judged',
  title: '判完的一批',
  status: 'in_review',
  updatedAt: at(2),
  reviewDecisions: [
    onMessage(1, 'approved'),
    onMessage(3, 'approved'),
    onMessage(5, 'rejected', { reason: 'normal' }),
  ],
});
const CLOSED = caseOf(SAMPLE_MESSAGES, {
  ...JUDGED,
  id: 'closed',
  title: '结案的一批',
  status: 'closed',
  closedAt: at(3),
  updatedAt: at(3),
});

/** 没判出风险，但有一条没分析成 */
const FAILED = caseOf(WITH_FAILED.slice(0, 2), { id: 'failed', title: '出过错的一批' });

/** 没判出风险，人看过标成有问题 */
const MISSED = caseOf([{ text: '老地方见。' }], {
  id: 'missed',
  title: '补上的一批',
  reviewDecisions: [onMessage(1, 'approved')],
});

const numbered = (count: number, rest: (i: number) => Partial<AnalysisCase> = () => ({})) =>
  Array.from({ length: count }, (_, i) =>
    caseOf(SAMPLE_MESSAGES, {
      id: `n${i + 1}`,
      title: `第 ${i + 1} 批`,
      updatedAt: at(i),
      ...rest(i),
    }),
  );

beforeEach(() => {
  forgetAll();
  useRun.setState({ phase: 'idle' }, true);
});
afterEach(() => {
  ['c1', ...server.cases.keys()].forEach(dropSession);
  vi.unstubAllGlobals();
});

function serve(...cases: AnalysisCase[]) {
  server = new FakeCaseServer(...cases);
  vi.stubGlobal('fetch', server.fetch);
}

function Opened() {
  return <h1>打开了 {useParams().caseId}</h1>;
}

/** 外框会把提示显示在最上面 */
function Notice() {
  return <p role="status">{(useLocation().state as { notice?: string } | null)?.notice}</p>;
}

function open() {
  window.history.replaceState(null, '', '/cases');
  return render(
    <BrowserRouter useTransitions={false}>
      <Notice />
      <Routes>
        <Route path="cases" element={<CasesPage />} />
        <Route path="cases/:caseId" element={<Opened />} />
        <Route path="import" element={<h1>导入页</h1>} />
      </Routes>
    </BrowserRouter>,
  );
}

const title = () => screen.getByRole('heading', { level: 1 });
const rowOf = (name: string) => screen.getByRole('link', { name }).closest('tr')!;
const names = () =>
  screen
    .queryAllByRole('row')
    .slice(1)
    .map((row) => within(row).getByRole('link').textContent);

describe('list', () => {
  it('says it is loading, then lists the cases with the newest change first', async () => {
    serve(JUDGED, CALM, CLOSED);
    open();
    expect(screen.getByText('正在加载…')).toBeInTheDocument();
    await screen.findByRole('table');
    expect(names()).toEqual(['结案的一批', '判完的一批', '闲聊']);
    expect(screen.queryByText('正在加载…')).not.toBeInTheDocument();
  });

  it('gives each case its worst sentence, its counts and how far it is', async () => {
    serve(
      caseOf(SAMPLE_MESSAGES, { reviewDecisions: [onMessage(1, 'approved')] }),
      JUDGED,
      CLOSED,
      CALM,
    );
    open();
    await screen.findByRole('table');

    const judged = within(rowOf('判完的一批'));
    expect(judged.getByText('老师带着做首单，加 wx_****teach31 进群。')).toBeInTheDocument();
    expect(judged.getByText('高危')).toBeInTheDocument();
    expect(judged.getByText('3 条可疑')).toBeInTheDocument();
    expect(judged.getByText('待结案')).toBeInTheDocument();
    expect(within(rowOf('学习群引流')).getByText('已处理 1 / 3')).toBeInTheDocument();
    expect(within(rowOf('结案的一批')).getByText('已结案')).toBeInTheDocument();
    expect(within(rowOf('闲聊')).getByText('没发现风险')).toBeInTheDocument();
    expect(within(rowOf('闲聊')).queryByText(/可疑/)).not.toBeInTheDocument();
  });

  it('counts the messages that were not analysed, and does not call the case free of risk', async () => {
    serve(FAILED);
    open();
    await screen.findByRole('table');
    const row = within(rowOf('出过错的一批'));
    expect(row.getByText('1 条没分析成')).toBeInTheDocument();
    expect(row.getByText('还不清楚')).toBeInTheDocument();
    expect(row.queryByText('没发现风险')).toBeNull();
  });

  it('does not call a case free of risk once a person found one in it', async () => {
    serve(MISSED);
    open();
    await screen.findByRole('table');
    const row = within(rowOf('补上的一批'));
    expect(row.getByText('人工补上')).toBeInTheDocument();
    expect(row.getByText('1 条人工补上')).toBeInTheDocument();
    expect(row.queryByText('没发现风险')).toBeNull();
  });

  it('calls a case with only false alarms what it is', async () => {
    serve(
      caseOf([SAMPLE_MESSAGES[0]], {
        reviewDecisions: [onMessage(1, 'rejected', { reason: 'normal' })],
      }),
    );
    open();
    expect(await screen.findByText('都是误报')).toBeInTheDocument();
  });

  it.each([
    [
      'what is left and how much of it is high risk',
      [caseOf(), JUDGED],
      '还有 3 条没处理，其中高危 1 条',
    ],
    [
      'no high risk once it is judged',
      [caseOf(SAMPLE_MESSAGES, { reviewDecisions: [onMessage(3, 'approved')] })],
      '还有 2 条没处理',
    ],
    // 判完的一批里还有两条没看过，不能说都判完了
    ['what still has to be closed', [JUDGED, CLOSED], '风险都判完了，还有 1 个没结案'],
    ['that there was nothing to judge', [CALM], '没发现风险，还有 1 个没结案'],
    ['that a person found something', [CALM, MISSED], '风险都判完了，还有 2 个没结案'],
    ['what was not analysed', [CALM, FAILED], '有 1 条没分析成，还有 2 个没结案'],
    ['that nothing is left', [CLOSED], '都结案了'],
  ])('tells in the title %s', async (_, cases, text) => {
    serve(...cases);
    open();
    await screen.findByRole('table');
    expect(title().textContent).toBe(text);
  });

  it('opens a case from its row', async () => {
    serve(caseOf());
    open();
    fireEvent.click(await screen.findByRole('link', { name: '学习群引流' }));
    expect(title()).toHaveTextContent('打开了 c1');
  });

  it('says how many cases are kept and for how long, and warns when it is full', async () => {
    serve(...numbered(50));
    open();
    expect(
      await screen.findByText('最多存 50 个案件，7 天没动过的会自动删掉。'),
    ).toBeInTheDocument();
    expect(screen.getByText('存满 50 个了，先删几个，才能存新的。')).toBeInTheDocument();
  });
});

describe('next case', () => {
  it('continues the newest case that is not finished, at the sentence that comes first', async () => {
    serve(caseOf(SAMPLE_MESSAGES, { updatedAt: at(0) }), JUDGED);
    open();
    const next = within(await screen.findByRole('region', { name: '接着处理' }));
    expect(await next.findByText('材料 3，高危')).toBeInTheDocument();
    expect(next.getByText('wx_****teach31').tagName).toBe('MARK');
    // 同一句话不写两遍
    expect(within(rowOf('学习群引流')).getByText('就是上面这句')).toBeInTheDocument();

    fireEvent.click(next.getByRole('link', { name: '继续处理' }));
    expect(title()).toHaveTextContent('打开了 c1');
  });

  it('puts a case with open high risks before newer ones without', async () => {
    serve(
      caseOf(SAMPLE_MESSAGES, { title: '还有高危', updatedAt: at(0) }),
      caseOf(SAMPLE_MESSAGES, {
        id: 'newer',
        title: '高危判完了',
        updatedAt: at(9),
        reviewDecisions: [onMessage(3, 'approved')],
      }),
    );
    open();
    const next = within(await screen.findByRole('region', { name: '接着处理' }));
    expect(next.getByText('还有高危')).toBeInTheDocument();
    expect(next.getByRole('link', { name: '继续处理' })).toHaveAttribute('href', '/cases/c1');
  });

  it('can still be continued when its sentence cannot be read', async () => {
    serve(caseOf());
    server.failures.push(null, 'offline');
    open();
    const next = within(await screen.findByRole('region', { name: '接着处理' }));
    expect(next.getByText('还有 3 条没处理')).toBeInTheDocument();
    await waitFor(() => expect(server.requests).toHaveLength(2));
    expect(next.getByRole('link', { name: '继续处理' })).toHaveAttribute('href', '/cases/c1');
  });

  it('is not there when everything is judged', async () => {
    serve(JUDGED);
    open();
    await screen.findByRole('table');
    expect(screen.queryByRole('region', { name: '接着处理' })).not.toBeInTheDocument();
  });
});

describe('without a list', () => {
  it('points to the import and the sample when there is no case yet', async () => {
    serve();
    open();
    expect(await screen.findByRole('heading', { name: '还没有案件' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '去导入' })).toHaveAttribute('href', '/import');
    expect(screen.getByRole('link', { name: '用样例试试' })).toHaveAttribute('href', routes.demo);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('says why the list could not be read and reads it again', async () => {
    serve(caseOf());
    server.failures.push('offline');
    open();
    expect(await screen.findByText('案件列表没有读出来。')).toBeInTheDocument();
    expect(screen.getByText('网络请求失败，请检查网络连接后重试')).toBeInTheDocument();
    expect(screen.queryByText('还没有案件')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByRole('link', { name: '学习群引流' })).toBeInTheDocument();
    expect(screen.queryByText('案件列表没有读出来。')).not.toBeInTheDocument();
  });

  it('says that a batch is being analysed, and lists its case when it is done', async () => {
    serve();
    useRun.setState({
      phase: 'running',
      page: routes.import,
      items: [{ content: '进群领资料', sourceType: 'desensitized' }],
      since: Date.now(),
      isSlow: true,
    });
    open();
    expect(await screen.findByText(/正在分析 1 条材料/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '去看看' })).toHaveAttribute('href', routes.import);

    server.cases.set('c1', caseOf());
    act(() => useRun.setState({ phase: 'idle' }, true));
    expect(await screen.findByRole('link', { name: '学习群引流' })).toBeInTheDocument();
    expect(screen.queryByText(/正在分析/)).not.toBeInTheDocument();
  });

  it('leads back to a batch that could not be analysed', async () => {
    serve(caseOf());
    useRun.setState({
      phase: 'failed',
      page: routes.sources(),
      batch: { items: [] },
      problem: '服务器忙',
    });
    open();
    expect(await screen.findByText(/刚才那批没分析成/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '去看看' })).toHaveAttribute('href', routes.sources());
  });

  it('leads to the result that could not be saved', async () => {
    serve();
    const snapshot = snapshotOf(SAMPLE_MESSAGES);
    useAnalysisStore
      .getState()
      .keepDraft({ title: '没存上的', snapshot, problem: '服务器忙' }, { texts: [] });
    open();
    expect(await screen.findByText(/刚分析的那批没存上/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '去看看' })).toHaveAttribute('href', '/cases/draft');
  });
});

describe('coming from a case', () => {
  it('reads the list again once the last judgement is saved, and keeps the old one if that fails', async () => {
    serve(caseOf());
    useAnalysisStore.getState().caseCreated('c1', { texts: [] });
    const session = caseSession('c1');
    session.load();
    await waitFor(() => expect(session.store.getState().load).toBe('ready'));
    open();
    await screen.findByRole('table');
    expect(title()).toHaveTextContent('还有 3 条没处理，其中高危 1 条');

    act(() => void session.judge('m3', 'confirmed'));
    await waitFor(() => expect(title()).toHaveTextContent('还有 2 条没处理'));

    server.failures.push(null, 'offline', 'offline');
    act(() => void session.judge('m1', 'confirmed'));
    expect(await screen.findByText('没能刷新，看到的是之前的内容。')).toBeInTheDocument();
    expect(title()).toHaveTextContent('还有 2 条没处理');
  });
});

describe('many cases', () => {
  it('shows the unfinished ones first and finds the others under 全部', async () => {
    serve(
      ...numbered(12, (i) =>
        i < 2
          ? {
              ...JUDGED,
              id: `n${i + 1}`,
              title: `第 ${i + 1} 批`,
              status: 'closed',
              updatedAt: at(i),
            }
          : {},
      ),
    );
    open();
    await screen.findByRole('table');
    expect(names()).toHaveLength(10);
    expect(names()).not.toContain('第 1 批');
    fireEvent.click(screen.getByRole('button', { name: '全部' }));
    expect(names()).toHaveLength(12);
  });

  it('searches the names and the sentences', async () => {
    serve(
      ...numbered(11),
      caseOf([{ text: '来 TG 找我', risks: [{ riskLevel: 'medium' }] }], {
        id: 'tg',
        title: '别的事',
        updatedAt: at(30),
      }),
    );
    open();
    await screen.findByRole('table');
    const search = screen.getByRole('searchbox', { name: '找案件名字、原话' });
    fireEvent.change(search, { target: { value: '第 11' } });
    expect(names()).toEqual(['第 11 批']);
    fireEvent.change(search, { target: { value: ' tg ' } });
    expect(names()).toEqual(['别的事']);
    fireEvent.change(search, { target: { value: '没有这个' } });
    expect(screen.getByText('没有找到。')).toBeInTheDocument();
  });

  it('leaves the filter and the search out of a short list, closed cases included', async () => {
    serve(...numbered(9), CLOSED);
    open();
    await screen.findByRole('table');
    expect(names()).toHaveLength(10);
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '全部' })).not.toBeInTheDocument();
  });

  it('says so when every case is closed', async () => {
    serve(
      ...numbered(11, () => ({
        status: 'closed',
        closedAt: at(1),
        reviewDecisions: JUDGED.reviewDecisions,
      })),
    );
    open();
    expect(await screen.findByText('没有未结案的案件。')).toBeInTheDocument();
  });
});

describe('rename', () => {
  const start = async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: '给「学习群引流」改名' }));
    return screen.getByRole('textbox', { name: '案件名字' });
  };

  it('saves the new name with Enter and uses it inside the case too', async () => {
    serve(caseOf());
    const input = await start();
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: '  新的名字  ' } });
    fireEvent.submit(input);

    expect(await screen.findByRole('link', { name: '新的名字' })).toBeInTheDocument();
    expect(server.writes).toEqual(['PATCH /api/cases/c1']);
    expect(screen.getByRole('button', { name: '给「新的名字」改名' })).toHaveFocus();
    await waitFor(() => expect(caseSession('c1').store.getState().record?.title).toBe('新的名字'));
  });

  it('leaves without saving on Esc, and sends nothing when the name did not change', async () => {
    serve(caseOf());
    const input = await start();
    fireEvent.change(input, { target: { value: '改一半' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.getByRole('link', { name: '学习群引流' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '给「学习群引流」改名' }));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(await screen.findByRole('link', { name: '学习群引流' })).toBeInTheDocument();
    expect(server.writes).toEqual([]);
  });

  it('cannot save an empty name', async () => {
    serve(caseOf());
    fireEvent.change(await start(), { target: { value: '   ' } });
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
  });

  it('keeps what was typed when it could not be saved', async () => {
    serve(caseOf());
    const input = await start();
    await waitFor(() => expect(server.requests).toHaveLength(2));
    server.failures.push('offline');
    fireEvent.change(input, { target: { value: '新的名字' } });
    fireEvent.submit(input);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '没改成：网络请求失败，请检查网络连接后重试',
    );
    expect(input).toHaveValue('新的名字');
  });

  it('is not offered for a closed case', async () => {
    serve(CLOSED);
    open();
    await screen.findByRole('table');
    expect(screen.queryByRole('button', { name: /改名/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '删除「结案的一批」' })).toBeInTheDocument();
  });
});

describe('delete', () => {
  const ask = async (name = '学习群引流') => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: `删除「${name}」` }));
    return within(screen.getByRole('group', { name: `删除「${name}」` }));
  };

  it('asks in the row, says it cannot be undone, and starts on 取消', async () => {
    serve(caseOf());
    const question = await ask();
    expect(question.getByText('材料和处理记录会一起删掉，找不回来。')).toBeInTheDocument();
    expect(question.getByRole('button', { name: '取消' })).toHaveFocus();
    fireEvent.click(question.getByRole('button', { name: '取消' }));
    expect(screen.getByRole('button', { name: '删除「学习群引流」' })).toHaveFocus();
    expect(server.writes).toEqual([]);
  });

  it('takes the case away everywhere and says so at the top', async () => {
    serve(caseOf(), CALM);
    useAnalysisStore.getState().caseCreated('c1', { texts: [] });
    const question = await ask();
    fireEvent.click(question.getByRole('button', { name: '删除' }));

    await waitFor(() => expect(names()).toEqual(['闲聊']));
    expect(screen.getByText('「学习群引流」删掉了。')).toBeInTheDocument();
    expect(server.writes).toEqual(['DELETE /api/cases/c1']);
    expect(useAnalysisStore.getState().currentCaseId).toBeNull();
    // 键盘还留在表格里，不会回到网页最上面
    expect(screen.getByRole('table').parentElement).toHaveFocus();
  });

  it('shows the empty page after the last one', async () => {
    serve(CALM);
    fireEvent.click((await ask('闲聊')).getByRole('button', { name: '删除' }));
    expect(await screen.findByRole('heading', { name: '还没有案件' })).toBeInTheDocument();
  });

  it('keeps the case and says why when it could not be deleted', async () => {
    serve(CALM);
    const question = await ask('闲聊');
    server.failures.push('offline');
    fireEvent.click(question.getByRole('button', { name: '删除' }));
    expect(await question.findByRole('alert')).toHaveTextContent(
      '没删掉：网络请求失败，请检查网络连接后重试',
    );
    expect(names()).toEqual(['闲聊']);
  });

  it('counts a case that another window deleted as deleted', async () => {
    serve(CALM, CLOSED);
    const question = await ask('闲聊');
    server.cases.delete('calm');
    fireEvent.click(question.getByRole('button', { name: '删除' }));
    await waitFor(() => expect(names()).toEqual(['结案的一批']));
  });
});
