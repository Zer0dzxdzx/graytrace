import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Relation } from '../../../../../contracts/generated/types';
import type { AnalysisCase } from '../../../api/cases';
import {
  caseOf,
  onMessage,
  SAMPLE_MESSAGES,
  snapshotOf,
  type FakeCaseServer,
  forgetAll,
  WITH_FAILED,
} from '../../../case/fixtures';
import { dropSession } from '../../../case/session';
import { useAnalysisStore } from '../../../store/analysisStore';
import { address, button, openWork, picked, press, serve, strip } from './openWork';

let server: FakeCaseServer;

beforeEach(() => {
  forgetAll();
  server = serve();
});
afterEach(() => {
  ['c1', 'c2', 'draft'].forEach(dropSession);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const at = (n: number) => ({ strip: n, row: n, map: n });
const isSaved = (count: number) => waitFor(() => expect(server.writes).toHaveLength(count));
const verdicts = () =>
  server.cases
    .get('c1')!
    .reviewDecisions.map(({ targetId, decision, reason }) => [targetId, decision, reason]);
const queue = () => screen.getByRole('complementary');
const row = (n: number) => queue().querySelector<HTMLElement>(`[data-n="${n}"]`)!;
/** 读屏听到的最后一句 */
const said = () =>
  screen.getAllByRole('status').find((line) => line.classList.contains('ui-aside'))!;
const judged = (...decisions: Parameters<typeof onMessage>[]): Partial<AnalysisCase> => ({
  status: 'in_review',
  reviewDecisions: decisions.map((item) => onMessage(...item)),
});
const ALL_RISKS = [
  [1, 'approved'],
  [3, 'approved'],
  [5, 'rejected', { reason: 'normal' }],
] as Parameters<typeof onMessage>[];

describe('选中哪一条', () => {
  it('opens at the first message to judge, and says how much there is', async () => {
    await openWork();
    expect(screen.getByRole('heading', { level: 1, name: '学习群引流' })).toBeInTheDocument();
    for (const fact of ['5条材料', '3条可疑', '1条高危'])
      expect(screen.getByText(fact.slice(1))).toHaveTextContent(fact);
    expect(picked()).toEqual(at(3));
    expect(address()).toBe('/cases/c1');
  });

  it('opens the message that the address names, and ignores one that is not there', async () => {
    const { unmount } = await openWork('/cases/c1?m=5');
    expect(picked()).toEqual(at(5));
    unmount();
    await openWork('/cases/c1?m=77');
    expect(picked()).toEqual(at(3));
  });

  it('picks the same message everywhere, from the map, the list or the arrow keys', async () => {
    await openWork();
    fireEvent.click(document.querySelector('.graph-hit--source[data-n="5"]')!);
    expect(picked()).toEqual(at(5));
    expect(address()).toBe('/cases/c1?m=5');
    fireEvent.click(row(1));
    expect(picked()).toEqual(at(1));
    press('ArrowDown');
    expect(picked()).toEqual(at(5));
    press('ArrowUp');
    press('ArrowUp');
    expect(picked()).toEqual(at(3));
    press('ArrowUp');
    expect(picked()).toEqual(at(3));
    expect(server.writes).toEqual([]);
  });

  it('keeps one tab stop in the list, and the focus goes along with the arrow keys', async () => {
    await openWork();
    act(() => row(3).focus());
    press('ArrowDown');
    expect(row(1)).toHaveFocus();
    expect(
      Array.from(queue().querySelectorAll<HTMLElement>('.ui-row')).filter(
        ({ tabIndex }) => tabIndex === 0,
      ),
    ).toEqual([row(1)]);
  });

  it('reads out which message it is now', async () => {
    await openWork();
    expect(said()).toBeEmptyDOMElement();
    fireEvent.click(row(4));
    expect(said()).toHaveTextContent('现在是材料 4，没发现风险，没看过');
  });
});

describe('右栏', () => {
  it('puts the risks first and the rest below to be checked', async () => {
    await openWork();
    expect(within(queue()).getByRole('heading', { name: '3 条风险' })).toBeInTheDocument();
    expect(
      Array.from(queue().querySelectorAll('.ui-row')).map((item) => item.getAttribute('data-n')),
    ).toEqual(['3', '1', '5', '4', '2']);
    expect(row(3)).toHaveTextContent(
      '高危诈骗引流材料 3待确认老师带着做首单，加 wx_****teach31 进群。',
    );
    expect(within(queue()).getByText('系统没发现风险的，抽查一下')).toBeInTheDocument();
    expect(row(4)).toHaveTextContent('材料 4和材料 3 同一个号没看过');
    expect(within(queue()).queryByRole('group', { name: '只看' })).toBeNull();
  });

  const many = () =>
    serve(
      caseOf(
        Array.from({ length: 10 }, (_, i) => ({
          text: `第 ${i + 1} 句`,
          risks: i < 4 ? [{ riskLevel: i === 0 ? ('high' as const) : ('medium' as const) }] : [],
        })),
      ),
    );

  it('offers filters for a long list, and the arrow keys and the next one stay inside them', async () => {
    server = many();
    await openWork();
    const tab = (name: RegExp) => within(queue()).getByRole('button', { name });
    fireEvent.click(tab(/^待确认 4/));
    expect(queue().querySelectorAll('.ui-row')).toHaveLength(4);
    fireEvent.click(tab(/^高危 1/));
    press('ArrowDown');
    expect(picked()).toEqual(at(1));
    fireEvent.click(tab(/^判过 0/));
    expect(within(queue()).getByText('这里没有了。')).toBeInTheDocument();
    fireEvent.click(tab(/^待确认 4/));
    press('1');
    expect(picked()).toEqual(at(2));
    expect(queue().querySelectorAll('.ui-row')).toHaveLength(3);
    await isSaved(1);
  });

  it('lists the repeats that were merged, and where each one went', async () => {
    const analysisSnapshot = {
      ...snapshotOf(SAMPLE_MESSAGES),
      materialNumbers: [1, 2, 1, 3, 4, 2, 5],
    };
    server = serve(caseOf([], { analysisSnapshot }));
    await openWork();
    fireEvent.click(screen.getByText('重复 2 条，已合并'));
    expect(screen.getAllByText(/一字不差/).map(({ textContent }) => textContent)).toEqual([
      '放进来的第 3 条，和材料 1 一字不差',
      '放进来的第 6 条，和材料 2 一字不差',
    ]);
  });

  it('says which of the inputs had nothing to read', async () => {
    const analysisSnapshot = {
      ...snapshotOf(SAMPLE_MESSAGES),
      materialNumbers: [1, null, 2, 3, 4, 5],
    };
    server = serve(caseOf([], { analysisSnapshot }));
    await openWork();
    fireEvent.click(screen.getByText('空白 1 条，没有分析'));
    expect(screen.getByText('放进来的第 2 条没有能看见的字')).toBeInTheDocument();
    expect(screen.queryByText(/已合并/)).toBeNull();
  });

  it('does not claim that a case without findings is safe', async () => {
    server = serve(caseOf([{ text: '今天天气不错。' }]));
    await openWork();
    expect(within(queue()).getByRole('heading', { name: '没发现风险' })).toBeInTheDocument();
    expect(strip()).toHaveTextContent('系统没发现风险，不等于安全。');
  });

  it('stops saying that nothing was found once a person marked a message', async () => {
    const reviewDecisions = [onMessage(1, 'approved')];
    server = serve(caseOf([{ text: '老地方见。' }], { reviewDecisions }));
    await openWork();
    expect(within(queue()).getByRole('heading', { level: 2 })).toHaveTextContent('1 条人工补上');
  });
});

describe('一条一条判', () => {
  it('confirms with the button, goes to the next one, moves the focus there and says so', async () => {
    await openWork();
    fireEvent.click(within(strip()).getByRole('button', { name: '确认风险' }));
    expect(picked()).toEqual(at(1));
    expect(within(strip()).getByText('材料 1')).toHaveFocus();
    expect(said()).toHaveTextContent('材料 3 已确认风险。现在是材料 1，诈骗引流，中危，待确认');
    expect(
      screen
        .getAllByRole('status')
        .filter((line) => line.textContent?.includes('材料 3 已确认风险')),
    ).toHaveLength(1);
    expect(row(3)).toHaveTextContent('已确认');
    await isSaved(1);
    expect(verdicts()).toEqual([['m3', 'approved', undefined]]);
  });

  it('asks why it is a false alarm before it counts', async () => {
    await openWork();
    press('2');
    const reasons = within(strip()).getByRole('group', { name: '为什么是误报？' });
    expect(
      within(reasons)
        .getAllByRole('button')
        .map(({ textContent }) => textContent),
    ).toEqual(['正常聊天1', '证据不够2', '黑话认错了3', '其他4', '取消Esc']);
    expect(within(reasons).getByRole('button', { name: '正常聊天' })).toHaveFocus();
    expect(server.writes).toEqual([]);
    press('3');
    expect(picked()).toEqual(at(1));
    await isSaved(1);
    expect(verdicts()).toEqual([['m3', 'rejected', 'slang']]);
  });

  it('takes the question back with Escape, and forgets it when another message is picked', async () => {
    await openWork();
    press('2');
    press('Escape');
    expect(within(strip()).getByRole('button', { name: '误报' })).toHaveFocus();
    press('2');
    fireEvent.click(row(5));
    expect(screen.queryByText('为什么是误报？')).toBeNull();
    fireEvent.click(row(3));
    expect(screen.queryByText('为什么是误报？')).toBeNull();
    expect(server.writes).toEqual([]);
  });

  it('asks another question when the system found nothing', async () => {
    await openWork('/cases/c1?m=2');
    fireEvent.click(within(strip()).getByRole('button', { name: '有问题' }));
    expect(said()).toHaveTextContent('材料 2 已人工补上');
    expect(picked()).toEqual(at(4));
    press('2');
    expect(said()).toHaveTextContent('材料 4 看过，没问题');
    expect(picked()).toEqual(at(3));
    await isSaved(2);
    expect(verdicts()).toEqual([
      ['m2', 'approved', undefined],
      ['m4', 'rejected', undefined],
    ]);
  });

  it('undoes with Z, returns to that message and says so', async () => {
    await openWork();
    press('1');
    press('z');
    expect(picked()).toEqual(at(3));
    expect(said()).toHaveTextContent('材料 3 的判断撤销了。现在是材料 3，诈骗引流，高危，待确认');
    await isSaved(2);
    expect(verdicts()).toEqual([]);
  });

  it('can judge again until the case is closed, and stays there to show the change', async () => {
    server = serve(
      caseOf(SAMPLE_MESSAGES, {
        ...judged([3, 'approved']),
        events: [
          {
            seq: 1,
            at: '2026-05-21T09:00:00Z',
            action: 'decided',
            targetType: 'message',
            targetId: 'm3',
          },
        ],
      }),
    );
    await openWork('/cases/c1?m=3');
    expect(within(strip()).getByText('已确认风险')).toHaveTextContent(/已确认风险5 月 21 日/);
    press('2');
    expect(server.writes).toEqual([]);
    fireEvent.click(button('改判'));
    expect(within(strip()).getByRole('button', { name: '确认风险' })).toHaveFocus();
    press('2');
    fireEvent.click(button('证据不够'));
    expect(picked()).toEqual(at(3));
    expect(within(strip()).getByText('已标为误报')).toHaveTextContent('证据不够');
    expect(button('改判')).toHaveFocus();
    await isSaved(1);
  });

  it('can leave the judgement as it was', async () => {
    server = serve(caseOf(SAMPLE_MESSAGES, judged([3, 'approved'])));
    await openWork('/cases/c1?m=3');
    fireEvent.click(button('改判'));
    fireEvent.click(button('取消'));
    expect(button('改判')).toHaveFocus();
    expect(server.writes).toEqual([]);
  });

  it('does not take 1 and 2 typed into the search for an answer', async () => {
    await openWork();
    act(() => screen.getByRole('searchbox').focus());
    press('1');
    press('2');
    expect(screen.queryByText('为什么是误报？')).toBeNull();
    expect(server.writes).toEqual([]);
  });
});

describe('没分析成的', () => {
  /** 标题和它下面那几条 */
  const under = (name: string) =>
    Array.from(
      within(queue())
        .getByRole('heading', { name })
        .nextElementSibling!.querySelectorAll('[data-n]'),
      (item) => item.getAttribute('data-n'),
    );

  it('stands apart from those the system found no risk in, on every part of the page', async () => {
    server = serve(caseOf(WITH_FAILED));
    await openWork('/cases/c1?m=2');
    expect(screen.getByText('条没分析成')).toHaveTextContent('1条没分析成');
    expect(under('没分析成的，要人工看一遍')).toEqual(['2']);
    expect(under('系统没发现风险的，抽查一下')).toEqual(['1']);
    expect(row(2)).toHaveTextContent('材料 2没分析成老地方见，懂的来。');
    expect(strip()).toHaveTextContent('没分析成。这条材料分析时出了错，没有结果，要人工看一遍。');
    expect(strip()).not.toHaveTextContent('没发现风险');
  });

  it('does not say that nothing was found when there is no risk beside it', async () => {
    server = serve(caseOf(WITH_FAILED.slice(0, 2)));
    await openWork();
    expect(picked().row).toBe(2);
    expect(within(queue()).getByRole('heading', { level: 2 })).toHaveTextContent('1 条没分析成');
  });

  it('still asks for it after the last risk, and goes on once it has been read', async () => {
    server = serve(caseOf(WITH_FAILED.slice(1), judged()));
    await openWork();
    press('1');
    expect(said()).toHaveTextContent('材料 2 已确认风险。风险都判完了，还有 1 条没分析成');
    expect(within(queue()).getByText('还有 1 条没分析成').parentElement).toHaveTextContent(
      '还有 1 条没分析成没有结果，不等于安全。',
    );
    fireEvent.click(within(queue()).getByRole('button', { name: '去看看' }));
    expect(picked().row).toBe(1);
    press('2');
    expect(await screen.findByRole('heading', { name: '处置页' })).toBeInTheDocument();
    await isSaved(2);
  });
});

describe('判完以后', () => {
  it('goes on to the actions after the very last one', async () => {
    server = serve(caseOf(SAMPLE_MESSAGES, judged(...ALL_RISKS, [2, 'rejected'])));
    await openWork();
    expect(picked()).toEqual(at(4));
    press('2');
    expect(await screen.findByRole('heading', { name: '处置页' })).toBeInTheDocument();
    await isSaved(1);
  });

  it('does not leave while there are messages nobody has read, but asks', async () => {
    server = serve(caseOf(SAMPLE_MESSAGES, judged([1, 'approved'], [3, 'approved'])));
    await openWork();
    expect(within(queue()).getByText('已处理 2 / 3')).toBeInTheDocument();
    expect(within(queue()).getByRole('button', { name: '还有 1 条待确认' })).toBeDisabled();
    press('1');
    expect(picked()).toEqual(at(5));
    expect(said()).toHaveTextContent('材料 5 已确认风险。风险都判完了，还有 2 条没看过');
    expect(within(queue()).getByText('还有 2 条没看过')).toBeInTheDocument();
    expect(within(queue()).getByRole('link', { name: '去处置' })).toHaveAttribute(
      'href',
      '/cases/c1/actions',
    );
    fireEvent.click(within(queue()).getByRole('button', { name: '去看看' }));
    expect(picked()).toEqual(at(4));
    await isSaved(1);
  });

  it('offers only the actions when everything was read', async () => {
    server = serve(caseOf(SAMPLE_MESSAGES, judged(...ALL_RISKS, [2, 'rejected'], [4, 'rejected'])));
    await openWork();
    expect(within(queue()).getByText('已处理 3 / 3')).toBeInTheDocument();
    expect(within(queue()).getByRole('link', { name: '去处置' })).toBeInTheDocument();
    expect(within(queue()).queryByText(/没看过/)).toBeNull();
  });
});

describe('不能判的时候', () => {
  const closed = () =>
    caseOf(SAMPLE_MESSAGES, {
      ...judged(...ALL_RISKS),
      status: 'closed',
      closedAt: '2026-06-01T01:00:00Z',
    });

  it('shows a closed case without any way to change it, and leads to the next case', async () => {
    server = serve(closed(), caseOf(SAMPLE_MESSAGES, { id: 'c2', title: '第二个' }));
    await openWork('/cases/c1?m=3');
    expect(within(strip()).getByText('已结案，重新打开才能改')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '改判' })).toBeNull();
    press('1');
    expect(server.writes).toEqual([]);
    const [next] = await within(queue()).findAllByRole('link', { name: '下一个案件' });
    expect(next).toHaveAttribute('href', '/cases/c2');
  });

  it('can be opened again right here, and then be judged again', async () => {
    server = serve(closed());
    await openWork('/cases/c1?m=3');
    fireEvent.click(within(queue()).getByRole('button', { name: '重新打开' }));
    expect(await within(strip()).findByRole('button', { name: '改判' })).toBeInTheDocument();
    expect(server.writes).toHaveLength(1);
  });

  it('leads back to the list when there is no other case', async () => {
    server = serve(closed());
    await openWork();
    expect(within(queue()).getByRole('link', { name: '回案件列表' })).toHaveAttribute(
      'href',
      '/cases',
    );
  });

  it('can be read but not judged while it was not saved', async () => {
    useAnalysisStore
      .getState()
      .keepDraft(
        { title: '诈骗引流', snapshot: snapshotOf(SAMPLE_MESSAGES), problem: '连不上服务器' },
        { texts: [] },
      );
    await openWork('/cases/draft');
    for (const name of ['确认风险', '误报'])
      expect(within(strip()).getByRole('button', { name })).toBeDisabled();
    expect(within(strip()).getByText('没存上，存好才能判')).toBeInTheDocument();
    press('1');
    press('ArrowDown');
    expect(picked()).toEqual(at(1));
    expect(server.requests).toEqual([]);
  });

  it('explains a case that has no messages in it', async () => {
    server = serve(caseOf([]));
    await openWork();
    expect(screen.getByRole('heading', { name: '这个案件里没有材料' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '去导入' })).toBeInTheDocument();
  });
});

describe('找和列表', () => {
  const relation: Relation = {
    id: 'r1',
    sourceEntityId: 'entity-wx_****teach31',
    targetEntityId: 'entity-进群',
    relationType: 'lures_to',
    confidence: 0.9,
    evidenceIds: ['ev3'],
  };
  const search = () => screen.getByRole('searchbox', { name: '找账号、群、链接' });
  const type = (value: string) => fireEvent.change(search(), { target: { value } });
  const names = () =>
    screen
      .getAllByRole('row')
      .slice(1)
      .map((line) => line.querySelector('b')!.textContent);

  beforeEach(() => {
    server = serve(
      caseOf([], {
        analysisSnapshot: {
          ...snapshotOf(SAMPLE_MESSAGES),
          relations: [relation],
          messageTimes: SAMPLE_MESSAGES.map((_, i) => `2026-05-2${i + 1}T04:00:00Z`),
        },
      }),
    );
  });

  it('fades the rest of the map, counts what it found, and Enter goes from one to the next', async () => {
    await openWork();
    type('teach');
    expect(screen.getByText('找到 1 个')).toBeInTheDocument();
    expect(document.querySelectorAll('.graph-hit--source.graph-hit--faint')).toHaveLength(3);
    fireEvent.keyDown(search(), { key: 'Enter' });
    expect(picked()).toEqual(at(4));
    fireEvent.keyDown(search(), { key: 'Enter' });
    expect(picked()).toEqual(at(3));
    type('abc');
    expect(screen.getByText('找到 1 个，1 个只在列表里')).toBeInTheDocument();
    type('没有的');
    expect(screen.getByText('没有找到，换个词试试')).toBeInTheDocument();
    fireEvent.keyDown(search(), { key: 'Enter' });
    expect(picked()).toEqual(at(3));
  });

  it('filters by a legend entry, and Escape brings everything back', async () => {
    const { unmount } = await openWork();
    fireEvent.click(button('高危'));
    expect(document.querySelectorAll('.graph-hit--source.graph-hit--faint')).toHaveLength(4);
    press('Escape');
    expect(document.querySelector('.graph-hit--faint')).toBeNull();
    expect(button('高危')).toHaveAttribute('aria-pressed', 'false');
    type('teach');
    press('Escape');
    expect(search()).toHaveValue('');
    expect(document.querySelector('.graph-hit--faint')).toBeNull();
    type('teach');
    unmount();
    await openWork();
    expect(search()).toHaveValue('');
  });

  it('goes to the search on Ctrl+F, but leaves the key to the browser while typing and on other pages', async () => {
    const { unmount } = await openWork();
    expect(press('f', { ctrlKey: true })).toBe(false);
    expect(search()).toHaveFocus();
    expect(press('f', { ctrlKey: true })).toBe(true);
    unmount();
    expect(press('f', { ctrlKey: true })).toBe(true);
  });

  it('switches between map and list in the address and keeps the message', async () => {
    await openWork('/cases/c1?m=5');
    fireEvent.click(button('列表'));
    expect(address()).toBe('/cases/c1?m=5&view=list');
    expect(screen.getByRole('table')).toBeInTheDocument();
    fireEvent.click(button('地图'));
    expect(address()).toBe('/cases/c1?m=5');
    expect(picked()).toEqual(at(5));
  });

  it('lists every object with what it is connected to and where it was seen', async () => {
    await openWork('/cases/c1?view=list');
    expect(screen.getAllByRole('columnheader').map(({ textContent }) => textContent)).toEqual([
      '对象',
      '类型',
      '连到',
      '出现在',
    ]);
    expect(names()[0]).toBe('wx_****teach31');
    expect(screen.getAllByRole('row')[1]).toHaveTextContent(
      'wx_****teach31高危账号某个群材料 3、4',
    );
    expect(screen.getByText('共 5 个，其中 3 个没有连线')).toBeInTheDocument();
    const numbers = within(screen.getAllByRole('row')[1]);
    expect(numbers.getByRole('button', { current: true })).toHaveAccessibleName('材料 3');
    fireEvent.click(numbers.getByRole('button', { name: '材料 4' }));
    expect(strip()).toHaveAccessibleName('材料 4 的原话');
    expect(address()).toBe('/cases/c1?view=list&m=4');
  });

  it('filters the list by type, by what has no line, by day and by name', async () => {
    await openWork('/cases/c1?view=list');
    fireEvent.click(button(/^群组 2/));
    expect(names()).toEqual(['内部学习群', '某个群没写名字']);
    expect(screen.getByText('找到 2 个，其中 1 个没有连线')).toBeInTheDocument();
    fireEvent.click(button(/^没有连线 3/));
    expect(names()).toHaveLength(3);
    fireEvent.click(button(/^全部 5/));
    fireEvent.change(screen.getByLabelText('从哪天'), { target: { value: '2026-05-25' } });
    expect(names()).toEqual(['联系方式 ****']);
    fireEvent.click(button('不限时间'));
    expect(names()).toHaveLength(5);
    type('没有的');
    expect(screen.getByText('没有找到，换个条件试试。')).toBeInTheDocument();
  });

  it('leaves the days out when the times are unknown, and says so when nothing was recognised', async () => {
    server = serve(caseOf([{ text: '今天天气不错。' }]));
    await openWork('/cases/c1?view=list');
    expect(screen.queryByRole('group', { name: '按时间筛' })).toBeNull();
    expect(screen.getByText('这批材料里没找到账号、群或链接。')).toBeInTheDocument();
  });
});
