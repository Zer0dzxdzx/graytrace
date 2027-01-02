import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QualityIssue } from '../../../../../contracts/generated/types';
import { caseOf, onMessage, forgetAll, WITH_FAILED } from '../../../case/fixtures';
import { DRAFT_ID } from '../../../routes';
import { RULE_NOTE } from '../../../utils/report';
import {
  caseWithout,
  JUDGED,
  judgedCase,
  MESSAGES,
  onFinding,
  snapshotWith,
} from '../shared/fixtures';
import { forget, goTo, openCase } from '../shared/openCase';
import { printReport } from './printReport';

vi.mock('./printReport', () => ({ printReport: vi.fn().mockResolvedValue(undefined) }));

const PAGE = '/cases/c1/report';
const scrolledTo = vi.fn();

beforeEach(() => {
  Element.prototype.scrollIntoView = function scrollIntoView(this: Element, options) {
    scrolledTo(this.id, (options as ScrollIntoViewOptions).behavior);
  };
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  act(() => forgetAll());
  forget('c1', 'c2', DRAFT_ID);
});

const side = () => within(screen.getByRole('complementary', { name: '复核结果' }));
const chapter = (n: number) => screen.getByRole('article', { name: `材料 ${n}` });
const shown = () => screen.getAllByRole('article').map((item) => item.getAttribute('aria-label'));
const button = (name: string | RegExp) => side().getByRole('button', { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));

const issue = (
  id: string,
  severity: QualityIssue['severity'],
  message: string,
  sectionId?: string,
): QualityIssue => ({ id, type: 'no_evidence', severity, message, evidenceIds: [], sectionId });
function withReport(change: Partial<NonNullable<ReturnType<typeof snapshotWith>['report']>>) {
  const snapshot = snapshotWith();
  return { ...snapshot, report: { ...snapshot.report!, ...change } };
}

/** 导出的文件叫什么、里面写了什么 */
function catchDownload() {
  const file = { name: '', text: '' };
  vi.stubGlobal(
    'URL',
    Object.assign(URL, {
      createObjectURL: (blob: Blob) => {
        void blob.text().then((text) => {
          file.text = text;
        });
        return 'blob:report';
      },
      revokeObjectURL: vi.fn(),
    }),
  );
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(
    this: HTMLAnchorElement,
  ) {
    file.name = this.download;
  });
  return file;
}

describe('ReportPage', () => {
  it('opens with the title of the case, one sentence about the whole batch, and every count', async () => {
    await openCase(PAGE, judgedCase());
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^学习群引流$/);
    expect(screen.getByText('5 条材料里有 2 条有风险：1 条高危、1 条中危。')).toBeInTheDocument();
    expect(
      side()
        .getAllByRole('term')
        .map((item) => item.textContent),
    ).toEqual(['确认风险', '误报', '没确认', '没看过']);
    expect(
      side()
        .getAllByRole('definition')
        .map((item) => item.textContent),
    ).toEqual(['2', '1', '0', '2']);
    expect(side().getByText('没看过的 2 条，系统没发现风险，不等于安全。')).toBeInTheDocument();
  });

  it('says which messages were not analysed', async () => {
    await openCase(PAGE, caseOf(WITH_FAILED, { reviewDecisions: [onMessage(3, 'approved')] }));
    expect(side().getByText('没分析成').nextSibling).toHaveTextContent('1');
    expect(side().getByText('材料 2 没分析成，没有结果，不等于安全。')).toBeInTheDocument();
  });

  it('has one chapter for each confirmed message, the most serious first, each leading back to 研判', async () => {
    await openCase(PAGE, judgedCase());
    expect(shown()).toEqual(['材料 3', '材料 1']);
    const first = within(chapter(3));
    expect(first.getByRole('heading', { level: 2 })).toHaveTextContent('高危诈骗引流');
    expect(first.getByText('材料 3 的说明。')).toBeInTheDocument();
    expect(first.getByText(MESSAGES[2].text, { selector: 'blockquote' })).toBeInTheDocument();
    expect(first.getByRole('link', { name: '材料 3' })).toHaveAttribute('href', '/cases/c1?m=3');
  });

  it('leaves out false alarms and open messages, and says so', async () => {
    await openCase(PAGE, judgedCase());
    expect(screen.queryByText('材料 5 的说明。')).toBeNull();
    expect(screen.getByText(/^标为误报的不写进报告。/)).toBeInTheDocument();
  });

  it('follows the decisions of old cases, which were made on findings', async () => {
    await openCase(
      PAGE,
      judgedCase({
        reviewDecisions: [
          onFinding(1, 'approved'),
          onFinding(3, 'rejected'),
          onFinding(5, 'rejected'),
        ],
      }),
    );
    expect(shown()).toEqual(['材料 1']);
  });

  it('is marked as a draft while something is open, counts it, and leads back to it', async () => {
    await openCase(PAGE, judgedCase({ reviewDecisions: [onMessage(1, 'approved')] }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('学习群引流 草稿');
    expect(screen.getByText('已确认 1 条，还有 2 条没确认，没写进报告。')).toBeInTheDocument();
    expect(button('导出草稿')).toBeInTheDocument();
    expect(side().queryByRole('button', { name: '结案' })).toBeNull();
    expect(side().getByRole('link', { name: '回去研判，还有 2 条' })).toHaveAttribute(
      'href',
      '/cases/c1?m=3',
    );
  });

  it('has nothing to export before anything is confirmed', async () => {
    await openCase(PAGE, judgedCase({ reviewDecisions: [] }));
    expect(screen.getByText('还没有确认的风险，还有 3 条没判。')).toBeInTheDocument();
    expect(screen.queryByRole('article')).toBeNull();
    expect(screen.queryByRole('img', { name: /关系图/ })).toBeNull();
    expect(side().queryByRole('button', { name: /导出/ })).toBeNull();
  });

  it('can still be exported and closed when everything turned out to be a false alarm', async () => {
    await openCase(
      PAGE,
      judgedCase({ reviewDecisions: [1, 3, 5].map((n) => onMessage(n, 'rejected')) }),
    );
    expect(screen.getByText('5 条材料里没有确认的风险。')).toBeInTheDocument();
    expect(button('导出报告')).toBeInTheDocument();
    expect(button('结案')).toBeEnabled();
  });

  it('works from the decisions alone when the analysis wrote no report', async () => {
    await openCase(PAGE, judgedCase({ analysisSnapshot: snapshotWith({ report: null }) }));
    expect(screen.getByText('这次分析没有写出说明，下面只按人工判断列出。')).toBeInTheDocument();
    expect(shown()).toEqual(['材料 3', '材料 1']);
    expect(side().queryByText(/质检/)).toBeNull();
    expect(chapter(3).id).toBe('message-3');
  });

  it('keeps what each chapter rests on folded until it is asked for', async () => {
    await openCase(PAGE, judgedCase());
    const details = within(chapter(3)).getByText('看证据').closest('details')!;
    expect(details.open).toBe(false);
    const facts = within(details);
    expect(
      facts.getByText('wx_****teach31（账号）、某个群（没写名字）、600 元（金额）'),
    ).toBeInTheDocument();
    expect(facts.getByText('wx_****teach31 交易途径 600 元')).toBeInTheDocument();
    // 原话就在旁边，里面不再摘一遍
    expect(facts.queryByText(/老师带着做首单/)).toBeNull();
    expect(facts.getByText('没填出处')).toBeInTheDocument();
    expect(facts.queryByText(/95%/)).toBeNull();
  });

  it('folds it again when another case is shown', async () => {
    await openCase(PAGE, judgedCase(), judgedCase({ id: 'c2', title: '另一个' }));
    await goTo('/cases/c2/report');
    await screen.findByRole('heading', { level: 1, name: '另一个' });
    await goTo(PAGE);
    fireEvent.click(within(chapter(3)).getByText('看证据'));
    expect(within(chapter(3)).getByRole('group')).toHaveAttribute('open');
    // 两个案件都读过了，中间不再有「正在打开」
    await goTo('/cases/c2/report');
    expect(screen.getByRole('heading', { level: 1, name: '另一个' })).toBeInTheDocument();
    expect(within(chapter(3)).getByRole('group')).not.toHaveAttribute('open');
  });

  it('counts the evidence a chapter names but the result does not have', async () => {
    const sections = withReport({}).report.sections.map((section, i) =>
      i === 2 ? { ...section, evidenceIds: ['ev3', 'gone-1', 'gone-2'] } : section,
    );
    await openCase(PAGE, judgedCase({ analysisSnapshot: withReport({ sections }) }));
    expect(within(chapter(3)).getByText('还有 2 条证据找不到原文。')).toBeInTheDocument();
    expect(within(chapter(1)).queryByText(/找不到原文/)).toBeNull();
  });

  it('says under each text that still names an object that it was taken off by hand', async () => {
    await openCase(PAGE, caseWithout('wx_****teach31'));
    const line = '人工去掉了 wx_****teach31。';
    expect(within(chapter(3)).getByText(line)).toBeInTheDocument();
    expect(within(chapter(3)).getByText('没有连出关系')).toBeInTheDocument();
    expect(within(chapter(1)).queryByText(/人工去掉了/)).toBeNull();
    expect(screen.getByText(/话术很像/).parentElement).toHaveTextContent(line);
  });

  it('does not mention in the overview what the overview does not name', async () => {
    await openCase(PAGE, caseWithout('内部学习群', 'wx_****abc'));
    expect(screen.getByText(/话术很像/).parentElement).toHaveTextContent(
      /人工去掉了 wx_\*{4}abc。$/,
    );
    const facts = within(chapter(1));
    expect(facts.getByText('人工去掉了 内部学习群、wx_****abc。')).toBeInTheDocument();
    // 不能说成没找到
    expect(facts.getByText('都人工去掉了')).toBeInTheDocument();
  });

  it('shows the writing as plain text', async () => {
    const messages = MESSAGES.map((message, i) =>
      i === 2 ? { ...message, says: `<b>重点</b> & **加粗**${RULE_NOTE}` } : message,
    );
    await openCase(PAGE, caseOf(messages, { reviewDecisions: JUDGED }));
    expect(within(chapter(3)).getByText('<b>重点</b> & **加粗**')).toBeInTheDocument();
  });

  it('writes an overview only when every message it names is confirmed', async () => {
    const sections = [
      { heading: '整体情况', body: '两条话术很像。', evidenceIds: ['ev1', 'ev3'] },
      { heading: '其他', body: '这两条也像。', evidenceIds: ['ev3', 'ev5'] },
    ];
    await openCase(PAGE, judgedCase({ analysisSnapshot: withReport({ sections }) }));
    expect(screen.getByText('两条话术很像。')).toBeInTheDocument();
    expect(screen.queryByText('这两条也像。')).toBeNull();
  });

  it('says who wrote the report: rules, a model, or both, and then which chapter', async () => {
    const sections = withReport({}).report.sections.map((section, i) =>
      i === 2 ? { ...section, body: '大模型写的。' } : section,
    );
    await openCase(PAGE, judgedCase({ analysisSnapshot: withReport({ sections }) }));
    expect(within(chapter(3)).getByText('谁写的').parentElement).toHaveTextContent('谁写的大模型');
    expect(within(chapter(1)).getByText('谁写的').parentElement).toHaveTextContent('谁写的规则');
  });

  it('ends with who wrote it, the report number, and the time each step took', async () => {
    const agentSteps = [
      {
        id: 's1',
        agentName: 'compliance_clean' as const,
        status: 'success' as const,
        durationMs: 120,
        inputSummary: '',
        outputSummary: '',
        createdAt: '2026-05-21T09:00:00Z',
      },
    ];
    await openCase(PAGE, judgedCase({ analysisSnapshot: snapshotWith({ agentSteps }) }));
    expect(screen.getByText(/这份报告由规则写成/)).toHaveTextContent(
      /一步共 120 毫秒。报告编号 rpt-1，生成于 \d+ 月 \d+ 日 \d\d:\d\d。$/,
    );
    expect(
      screen.getByRole('cell', { name: '合规清洗', hidden: true }).closest('details'),
    ).not.toHaveAttribute('open');
  });

  it('warns above the report when a step of the analysis failed', async () => {
    const agentSteps = [
      {
        id: 's1',
        agentName: 'report_qa' as const,
        status: 'failed' as const,
        durationMs: 120,
        inputSummary: '',
        outputSummary: '',
        createdAt: '2026-05-21T09:00:00Z',
      },
    ];
    await openCase(PAGE, judgedCase({ analysisSnapshot: snapshotWith({ agentSteps }) }));
    expect(screen.getByText('分析有 1 步没做成，结果可能不完整。')).toBeInTheDocument();
  });

  it('records the decisions from early to late, and folds a long record', async () => {
    const event = (seq: number) => ({
      seq,
      at: `2026-06-01T09:${10 + seq}:00Z`,
      action: 'decided' as const,
      targetType: 'message' as const,
      targetId: 'm3',
      decision: seq % 2 ? ('approved' as const) : ('rejected' as const),
    });
    await openCase(
      PAGE,
      judgedCase({
        events: [
          { seq: 0, at: '2026-06-01T09:00:00Z', action: 'created' },
          ...Array.from({ length: 19 }, (_, i) => event(i + 1)),
        ],
      }),
    );
    const records = within(screen.getByRole('heading', { name: '处理记录' }).closest('section')!);
    expect(records.getAllByRole('listitem')).toHaveLength(12);
    expect(records.getAllByRole('listitem')[0]).toHaveTextContent(/^新建案件/);
    fireEvent.click(records.getByRole('button', { name: '看全部 20 条' }));
    expect(records.getAllByRole('listitem')).toHaveLength(20);
    expect(records.getByRole('button', { name: '只看开头' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('keeps decisions from before the log apart', async () => {
    await openCase(
      PAGE,
      judgedCase({
        reviewDecisions: [onFinding(1, 'approved', { createdAt: '2026-05-21T09:00:00Z' })],
        events: [],
      }),
    );
    expect(screen.getByText('以前的判断，没有逐次记录。')).toBeInTheDocument();
    expect(screen.getByText('材料 1 的诈骗引流：通过')).toBeInTheDocument();
  });
});

describe('the quality check', () => {
  it('says that nothing was found', async () => {
    await openCase(PAGE, judgedCase());
    expect(side().getByText('质检：没发现问题')).toBeInTheDocument();
  });

  it.each(['critical', 'warning'] as const)(
    'counts a %s issue as not passed, writes it in its chapter, and jumps to it from the side',
    async (severity) => {
      await openCase(
        PAGE,
        judgedCase({
          analysisSnapshot: withReport({
            qualityIssues: [issue('q1', severity, '章节「风险摘要」里的摘录对不上', 'section-003')],
          }),
        }),
      );
      expect(within(chapter(3)).getByText('质检没过').parentElement).toHaveTextContent(
        '质检没过摘录对不上',
      );
      expect(within(chapter(1)).queryByText('质检没过')).toBeNull();
      expect(side().getByText(/质检：1 处要看，在/)).toBeInTheDocument();
      fireEvent.click(side().getByRole('link', { name: '材料 3' }));
      await waitFor(() => expect(scrolledTo).toHaveBeenLastCalledWith('section-003', 'smooth'));
      expect(chapter(3)).toHaveFocus();
    },
  );

  it('shows an info issue as a hint, not as a failed check', async () => {
    await openCase(
      PAGE,
      judgedCase({
        analysisSnapshot: withReport({ qualityIssues: [issue('q1', 'info', '脱敏检查通过')] }),
      }),
    );
    expect(screen.getByText('质检提示').parentElement).toHaveTextContent('质检提示打码检查通过');
    expect(side().getByText('质检：没发现问题')).toBeInTheDocument();
  });

  it('counts the issues of messages that are not in the report instead of hiding them', async () => {
    await openCase(
      PAGE,
      judgedCase({
        analysisSnapshot: withReport({
          qualityIssues: [issue('q1', 'critical', '少一条证据', 'section-005')],
        }),
      }),
    );
    expect(side().getByText('质检：写进报告的没发现问题')).toBeInTheDocument();
    expect(side().getByText('没写进报告的部分有 1 处。')).toBeInTheDocument();
  });
});

describe('links to one place in the report', () => {
  it('goes straight to the chapter after loading, and slides there when only the part after # changes', async () => {
    await openCase(`${PAGE}#section-003`, judgedCase());
    expect(scrolledTo).toHaveBeenLastCalledWith('section-003', 'auto');
    expect(chapter(3)).toHaveFocus();
    await goTo('#section-001');
    await waitFor(() => expect(scrolledTo).toHaveBeenLastCalledWith('section-001', 'smooth'));
    expect(chapter(1)).toHaveFocus();
  });

  it('goes to the chapter of the message an object is in', async () => {
    await openCase(`${PAGE}#entity-entity-wx_****teach31`, judgedCase());
    expect(scrolledTo).toHaveBeenLastCalledWith('section-003', 'auto');
  });

  it('says why when that message is not in the report', async () => {
    await openCase(`${PAGE}#section-005`, judgedCase());
    expect(screen.getByRole('status')).toHaveTextContent('材料 5 没写进报告：误报。');
    expect(scrolledTo).not.toHaveBeenCalled();
  });

  it('says so when that message was not analysed', async () => {
    const reviewDecisions = [onMessage(3, 'approved')];
    await openCase(`${PAGE}#section-002`, caseOf(WITH_FAILED, { reviewDecisions }));
    expect(screen.getByRole('status')).toHaveTextContent('材料 2 没写进报告：没分析成。');
  });

  it.each(['', '#entity-gone', '#section-999'])(
    'stays at the top for an address ending in "%s"',
    async (hash) => {
      await openCase(PAGE + hash, judgedCase());
      expect(scrolledTo).not.toHaveBeenCalled();
      expect(screen.queryByText(/没写进报告：/)).toBeNull();
    },
  );
});

describe('exporting', () => {
  it('offers PDF and Markdown, and says how to save the PDF', async () => {
    await openCase(PAGE, judgedCase());
    expect(button('导出报告')).toHaveAttribute('aria-expanded', 'false');
    press('导出报告');
    expect(button('导出报告')).toHaveAttribute('aria-expanded', 'true');
    press('PDF');
    await waitFor(() => expect(printReport).toHaveBeenCalledTimes(1));
    const [name, report] = vi.mocked(printReport).mock.calls[0];
    expect(name).toBe('学习群引流');
    expect(report.items.map(({ n }) => n)).toEqual([3, 1]);
    expect(side().getByText('要 PDF，在打印窗口里选「另存为 PDF」。')).toBeInTheDocument();
  });

  it('saves Markdown with the decisions in it, and answers once on the button however often it is pressed', async () => {
    const file = catchDownload();
    await openCase(PAGE, judgedCase({ reviewDecisions: [onMessage(3, 'approved')] }));
    press('导出草稿');
    vi.useFakeTimers({ shouldAdvanceTime: true });
    press('Markdown');
    await waitFor(() => expect(button('已导出')).toBeInTheDocument());
    press('已导出');
    await waitFor(() => expect(file.text).toContain('已确认 1 条，还有 2 条没确认'));
    expect(file.name).toBe('学习群引流-草稿.md');
    expect(side().getAllByText('已导出')).toHaveLength(1);
    expect(side().getByText('已导出')).toHaveAttribute('aria-live', 'polite');
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(button('Markdown')).toBeInTheDocument();
  });

  it('says so when the print window could not be opened, and tries again', async () => {
    vi.mocked(printReport).mockRejectedValueOnce(new Error('no window'));
    await openCase(PAGE, judgedCase());
    press('导出报告');
    press('PDF');
    expect(await side().findByText('打印窗口没打开。')).toBeInTheDocument();
    press('重试');
    await waitFor(() => expect(printReport).toHaveBeenCalledTimes(2));
    expect(side().queryByText('打印窗口没打开。')).toBeNull();
  });
});

describe('closing the case from the report', () => {
  it('closes it, offers the next open case, and can be opened again', async () => {
    const server = await openCase(
      PAGE,
      judgedCase(),
      caseOf(undefined, { id: 'c2', title: '下一个' }),
    );
    press('结案');
    expect(await side().findByRole('link', { name: '下一个案件' })).toHaveAttribute(
      'href',
      '/cases/c2',
    );
    expect(screen.getByText('已结案')).toBeInTheDocument();
    await waitFor(() => expect(server.writes).toEqual(['POST /api/cases/c1/close']));
    press('重新打开');
    await waitFor(() => expect(server.writes).toHaveLength(2));
    expect(button('结案')).toBeEnabled();
  });

  it('goes back to the list when no other case is open', async () => {
    await openCase(
      PAGE,
      judgedCase({ status: 'closed', closedAt: '2026-06-01T09:00:00Z' }),
      caseOf(undefined, { id: 'c2', status: 'closed' }),
    );
    expect(side().getByRole('link', { name: '回案件列表' })).toHaveAttribute('href', '/cases');
  });

  it('shows the sentence of the server when it refuses, and stays open', async () => {
    const server = await openCase(PAGE, judgedCase());
    const refusal = { status: 409, detail: '还有 1 条风险没判，判完才能结案' };
    // 一起发出去的还有读案件列表，给「下一个案件」用
    server.failures.push(refusal, refusal);
    press('结案');
    expect(await screen.findByText('没存上：结案。')).toBeInTheDocument();
    expect(screen.getByText('还有 1 条风险没判，判完才能结案')).toBeInTheDocument();
    expect(screen.queryByText('已结案')).toBeNull();
  });
});
