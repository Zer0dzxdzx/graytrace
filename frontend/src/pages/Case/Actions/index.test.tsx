import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { caseOf, onMessage, forgetAll } from '../../../case/fixtures';
import { DRAFT_ID } from '../../../routes';
import { useAnalysisStore } from '../../../store/analysisStore';
import { JUDGED, judgedCase, onFinding, snapshotWith } from '../shared/fixtures';
import { forget, openCase } from '../shared/openCase';

const PAGE = '/cases/c1/actions';
const side = () => within(screen.getByRole('complementary', { name: '处理记录' }));
const row = (n: number) =>
  within(
    within(screen.getAllByRole('table')[0])
      .getByRole('link', { name: `材料 ${n}` })
      .closest('tr')!,
  );
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const title = () => screen.getByRole('heading', { level: 1 }).textContent;

afterEach(() => {
  vi.restoreAllMocks();
  act(() => forgetAll());
  forget('c1', 'c2', DRAFT_ID);
});

function useClipboard(writeText: () => Promise<void>) {
  const write = vi.fn<(text: string) => Promise<void>>(writeText);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: write },
  });
  return write;
}

describe('ActionsPage', () => {
  it('lists every confirmed message with its objects, what to do about each, its sentence and its level', async () => {
    await openCase(PAGE, judgedCase());
    expect(title()).toBe('要交出去的 2 条风险');
    const rows = within(screen.getAllByRole('table')[0]).getAllByRole('row').slice(1);
    expect(rows.map((item) => within(item).getAllByRole('link')[0].textContent)).toEqual([
      '材料 3',
      '材料 1',
    ]);
    expect(
      row(1)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['wx_****abc账号查账号去掉', '内部学习群群组查群去掉']);
    expect(row(3).getByText('老师带着做首单，加 wx_****teach31 进群。')).toBeInTheDocument();
    expect(row(3).getByText('高危')).toBeInTheDocument();
    expect(row(1).getByRole('link', { name: '材料 1' })).toHaveAttribute('href', '/cases/c1?m=1');
  });

  it('puts objects nobody can name in a list of their own, and never among the ones to look up', async () => {
    await openCase(
      PAGE,
      judgedCase({ reviewDecisions: [1, 3, 5].map((n) => onMessage(n, 'approved')) }),
    );
    expect(row(3).queryByText('某个群')).toBeNull();
    expect(row(5).getByText('没有能直接查的，要看原文')).toBeInTheDocument();
    const original = within(screen.getByRole('heading', { name: '要看原文' }).closest('section')!);
    expect(
      original
        .getAllByRole('row')
        .slice(1)
        .map((item) => item.textContent),
    ).toEqual([
      '材料 3某个群没写名字原话只写了「进群」，没说是哪个群',
      '材料 5联系方式 ****号码整个打了码，认不出是哪个',
    ]);
  });

  it('says so once when no source was filled in, instead of on every line', async () => {
    await openCase(PAGE, judgedCase());
    expect(
      screen.getByText('只收人工确认过的。这批没填出处，处置的人要按原话回原系统查。'),
    ).toBeInTheDocument();
    expect(screen.queryByText('没填出处')).toBeNull();
  });

  it('shows the source of each message when some were filled in', async () => {
    await openCase(
      PAGE,
      judgedCase({
        analysisSnapshot: snapshotWith({
          messageOrigins: ['巡查表第 2 行', null, null, null, null],
        }),
      }),
    );
    expect(screen.getByText('只收人工确认过的。处置的人按出处回原系统核对。')).toBeInTheDocument();
    expect(row(1).getByText('巡查表第 2 行')).toBeInTheDocument();
    expect(row(3).getByText('没填出处')).toBeInTheDocument();
  });

  it('links to the other messages the same object is in', async () => {
    await openCase(PAGE, judgedCase());
    expect(row(3).getByText(/也在材料/)).toBeInTheDocument();
    expect(row(3).getByRole('link', { name: '材料 4' })).toHaveAttribute('href', '/cases/c1?m=4');
  });

  it('counts what is still open and leads back to the first of it', async () => {
    await openCase(PAGE, judgedCase({ reviewDecisions: [onMessage(1, 'approved')] }));
    expect(screen.getByText('还有 2 条待确认，不在清单里。')).toBeInTheDocument();
    expect(side().getByRole('link', { name: '回去研判，还有 2 条' })).toHaveAttribute(
      'href',
      '/cases/c1?m=3',
    );
    expect(side().getByRole('link', { name: '先看报告草稿' })).toHaveAttribute(
      'href',
      '/cases/c1/report',
    );
    expect(side().queryByRole('button', { name: '结案' })).toBeNull();
  });

  it('says how a message gets here while nothing is confirmed', async () => {
    await openCase(PAGE, caseOf());
    expect(title()).toBe('还没有要交出去的');
    expect(
      screen.getByText('在「研判」里点「确认风险」，那条材料就会到这里。'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('button', { name: /清单/ })).toBeNull();
    // 下一步就写在这句话下面，右栏只有记录
    expect(screen.getByRole('link', { name: '回去研判，还有 3 条' })).toHaveAttribute(
      'href',
      '/cases/c1?m=3',
    );
    expect(side().queryByRole('link')).toBeNull();
  });

  it('says that nothing was confirmed once everything is judged', async () => {
    await openCase(
      PAGE,
      judgedCase({ reviewDecisions: [1, 3, 5].map((n) => onMessage(n, 'rejected')) }),
    );
    expect(title()).toBe('没有要交出去的');
    expect(screen.getByText('可疑的都判完了，没有一条确认是风险。')).toBeInTheDocument();
    expect(side().getByRole('button', { name: '结案' })).toBeEnabled();
  });

  it('follows the decisions of old cases, and says their time was not recorded', async () => {
    await openCase(
      PAGE,
      judgedCase({
        events: [],
        reviewDecisions: [
          onFinding(3, 'approved', { createdAt: '2026-05-21T09:00:00Z' }),
          onFinding(1, 'rejected', { createdAt: '2026-05-21T09:00:00Z' }),
        ],
      }),
    );
    expect(title()).toBe('要交出去的 1 条风险');
    expect(side().getByText('以前的判断，没有逐次记录。')).toBeInTheDocument();
    expect(side().getByText('材料 1 的诈骗引流：驳回')).toBeInTheDocument();
  });
});

describe('taking an object off the list', () => {
  it('leaves it where it was, keeps the focus, records it, and puts it back', async () => {
    const server = await openCase(PAGE, judgedCase());
    const take = screen.getByRole('button', { name: '把 wx_****abc 从清单里去掉' });
    take.focus();
    fireEvent.click(take);
    const back = screen.getByRole('button', { name: '把 wx_****abc 放回清单' });
    expect(back).toHaveFocus();
    expect(row(1).getByText('去掉了')).toBeInTheDocument();
    expect(await side().findByText('清单里去掉 wx_****abc')).toBeInTheDocument();
    fireEvent.click(back);
    await waitFor(() => expect(server.writes).toHaveLength(2));
    expect(row(1).getAllByRole('button')).toHaveLength(2);
    expect(row(1).queryByText('去掉了')).toBeNull();
  });

  it('puts it back by itself and says so when it could not be saved', async () => {
    const server = await openCase(PAGE, judgedCase());
    server.failures.push('offline');
    press('把 wx_****abc 从清单里去掉');
    expect(await screen.findByText('没存上：wx_****abc。')).toBeInTheDocument();
    expect(row(1).queryByText('去掉了')).toBeNull();
    press('重试');
    await waitFor(() => expect(row(1).getByText('去掉了')).toBeInTheDocument());
  });
});

describe('handing the list over', () => {
  it('copies it as text and answers on the button', async () => {
    const write = useClipboard(() => Promise.resolve());
    await openCase(PAGE, judgedCase());
    press('复制清单');
    expect(await screen.findByRole('button', { name: '已复制' })).toBeInTheDocument();
    expect(write).toHaveBeenCalledWith(
      '查收款方式：wx_****teach31（材料 3）\n查账号：wx_****abc（材料 1）\n查群：内部学习群（材料 1）',
    );
  });

  it('points to the file when the browser does not allow copying', async () => {
    useClipboard(() => Promise.reject(new Error('denied')));
    await openCase(PAGE, judgedCase());
    press('复制清单');
    expect(await screen.findByText('没复制上。')).toBeInTheDocument();
    expect(screen.queryByText('已复制')).toBeNull();
  });

  it.each([
    [JUDGED, '学习群引流-处置清单.csv'],
    [[onMessage(3, 'approved' as const)], '学习群引流-处置清单-没判完.csv'],
  ])(
    'saves it as a table, and the name says when something is still open',
    async (reviewDecisions, name) => {
      let saved = '';
      Object.assign(URL, { createObjectURL: () => 'blob:list', revokeObjectURL: vi.fn() });
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(
        this: HTMLAnchorElement,
      ) {
        saved = this.download;
      });
      await openCase(PAGE, judgedCase({ reviewDecisions }));
      press('导出清单');
      expect(await screen.findByRole('button', { name: '已导出' })).toBeInTheDocument();
      expect(saved).toBe(name);
    },
  );
});

describe('closing the case', () => {
  it('can be closed here once everything is judged; the list stays readable and cannot be changed', async () => {
    const server = await openCase(PAGE, judgedCase(), caseOf(undefined, { id: 'c2' }));
    expect(side().getByText('已判 3 条，其中误报 1 条')).toBeInTheDocument();
    expect(side().getByRole('link', { name: '看报告' })).toHaveAttribute(
      'href',
      '/cases/c1/report',
    );
    press('结案');
    await waitFor(() => expect(server.writes).toEqual(['POST /api/cases/c1/close']));
    expect(screen.getByText(/^已结案，重新打开才能改。只收人工确认过的。/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /从清单里去掉/ })).toBeNull();
    expect(screen.getByRole('button', { name: '导出清单' })).toBeEnabled();
    expect(await side().findByRole('link', { name: '下一个案件' })).toHaveAttribute(
      'href',
      '/cases/c2',
    );
    press('重新打开');
    await waitFor(() => expect(server.writes).toHaveLength(2));
    expect(screen.getAllByRole('button', { name: /从清单里去掉/ })).toHaveLength(3);
  });

  it('shows the sentence of the server when it refuses to close', async () => {
    const server = await openCase(PAGE, judgedCase());
    const refusal = { status: 409, detail: '还有 1 条风险没判，判完才能结案' };
    // 一起发出去的还有读案件列表，给「下一个案件」用
    server.failures.push(refusal, refusal);
    press('结案');
    expect(await screen.findByText('还有 1 条风险没判，判完才能结案')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '结案' })).toBeInTheDocument();
  });

  it('cannot change or close a batch that was not saved yet', async () => {
    act(() =>
      useAnalysisStore.setState({
        draft: {
          title: '没存上的',
          snapshot: snapshotWith({ riskFindings: [] }),
          problem: '网断了',
        },
      }),
    );
    await openCase(`/cases/${DRAFT_ID}/actions`);
    expect(screen.getByText('没存上，存好才能判。')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '结案' })).toBeDisabled();
  });
});
