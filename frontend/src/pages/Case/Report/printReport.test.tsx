import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { caseOf, onMessage, snapshotOf, WITH_FAILED } from '../../../case/fixtures';
import type { AnalysisCase } from '../../../api/cases';
import { caseWithout, judgedCase, reportOf, snapshotWith } from '../shared/fixtures';
import { printReport } from './printReport';

/** 打印窗口打开时，纸上是什么 */
async function printed(item: AnalysisCase, name = '报告'): Promise<Document> {
  let paper: Document | undefined;
  const add = document.body.append.bind(document.body);
  vi.spyOn(document.body, 'append').mockImplementation((...nodes) => {
    add(...nodes);
    const frame = nodes[0] as HTMLIFrameElement;
    frame.addEventListener('load', () => {
      const page = frame.contentWindow!;
      page.focus = vi.fn();
      page.print = () => {
        paper = page.document.cloneNode(true) as Document;
      };
    });
  });
  const { report, view } = reportOf(item);
  await printReport(name, report, view);
  return paper!;
}

const textOf = (paper: Document) => paper.body.textContent!;
const headings = (paper: Document, level: string) =>
  Array.from(paper.querySelectorAll(level), (item) => item.textContent);

afterEach(() => {
  vi.restoreAllMocks();
  document.querySelectorAll('iframe').forEach((frame) => frame.remove());
});

describe('the printed map', () => {
  it('has every colour the map on the page uses, with the same value', () => {
    const [map, paper, page] = [
      'src/components/RelationGraph/map.css',
      'src/pages/Case/Report/print.css',
      'src/styles/tokens.css',
    ].map((file) => readFileSync(file, 'utf8'));
    const used = map.matchAll(/(?:fill|stroke): [^;]*?;/g);
    const names = new Set([...used].flatMap(([rule]) => rule.match(/--[\w-]+/g) ?? []));
    expect(names).toContain('--red');
    const valueIn = (css: string, name: string) => css.match(new RegExp(`${name}: ([^;]+);`))?.[1];
    for (const name of names)
      expect([name, valueIn(paper, name)]).toEqual([name, valueIn(page, name)]);
  });
});

describe('printReport', () => {
  it('prints the case title, every count, and the confirmed messages in the same order as the page', async () => {
    const paper = await printed(judgedCase(), '学习群引流');
    expect(paper.title).toBe('学习群引流');
    expect(headings(paper, 'h1')).toEqual(['学习群引流']);
    expect(headings(paper, 'h2')).toEqual(['确认的风险', '要交出去的', '要看原文的', '处理记录']);
    expect(headings(paper, 'h3')).toEqual(['材料 3高危诈骗引流', '材料 1中危诈骗引流']);
    expect(Array.from(paper.querySelectorAll('.tally div'), (item) => item.textContent)).toEqual([
      '确认风险2',
      '误报1',
      '没确认0',
      '没看过2',
    ]);
    expect(textOf(paper)).toContain('这份报告由规则写成');
    expect(textOf(paper)).not.toContain('材料 5 的说明');
  });

  it('prints which messages were not analysed', async () => {
    const paper = await printed(
      caseOf(WITH_FAILED, { reviewDecisions: [onMessage(3, 'approved')] }),
    );
    expect(textOf(paper)).toContain('没分析成1');
    expect(textOf(paper)).toContain('材料 2 没分析成，没有结果，不等于安全。');
  });

  it('prints what to do about each object, with the reason', async () => {
    const rows = Array.from(
      (await printed(judgedCase())).querySelectorAll('tbody tr'),
      (row) => row.textContent,
    );
    expect(rows).toContain('wx_****abc 账号查账号看这个号还在哪里出现过，再定要不要封材料 1');
    expect(rows).toContain('材料 3某个群原话只写了「进群」，没说是哪个群');
  });

  it('prints under each text that still names an object that it was taken off by hand', async () => {
    const paper = await printed(caseWithout('wx_****teach31'));
    const line = '人工去掉了 wx_****teach31。';
    expect(paper.querySelector('article')!.textContent).toContain(`材料 3 的说明。${line}`);
    expect(textOf(paper)).toContain(`的话术很像。${line}`);
  });

  it('prints the evidence open, with the confidence of the system', async () => {
    const paper = await printed(judgedCase());
    expect(paper.querySelector('details')).toBeNull();
    expect(paper.querySelector('article')!.textContent).toContain('系统给的可信度95%');
  });

  it('prints a failed check beside the message it is about, a hint as a hint, and the number in the head', async () => {
    const snapshot = snapshotWith();
    const report = {
      ...snapshot.report!,
      qualityIssues: [
        {
          id: 'q1',
          type: 'no_evidence' as const,
          severity: 'warning' as const,
          message: '章节 <一> 未引用有效证据',
          evidenceIds: [],
          sectionId: 'section-003',
        },
        {
          id: 'q2',
          type: 'sensitive_leak' as const,
          severity: 'info' as const,
          message: '脱敏检查通过',
          evidenceIds: [],
        },
      ],
    };
    const paper = await printed(judgedCase({ analysisSnapshot: { ...snapshot, report } }));
    expect(textOf(paper)).toContain('质检：1 处要看，在材料 3。');
    expect(paper.querySelector('article')!.textContent).toContain(
      '质检没过章节 <一> 未引用有效证据',
    );
    expect(textOf(paper)).toContain('质检提示打码检查通过');
  });

  it('prints every decision with its time, older ones apart, and the number of open messages on a draft', async () => {
    const at = '2026-06-01T09:00:00Z';
    const paper = await printed(
      judgedCase({
        reviewDecisions: [
          onMessage(3, 'approved'),
          { targetType: 'relation', targetId: 'r1', decision: 'rejected', createdAt: at },
        ],
        events: [
          {
            seq: 2,
            at,
            action: 'decided',
            targetType: 'message',
            targetId: 'm3',
            decision: 'approved',
          },
        ],
      }),
    );
    expect(headings(paper, 'h1')).toEqual(['学习群引流（草稿）']);
    expect(textOf(paper)).toContain('已确认 1 条，还有 2 条没确认，没写进报告。');
    expect(textOf(paper)).toMatch(/材料 3：待确认，改为确认风险\d+ 月 \d+ 日/);
    expect(textOf(paper)).toContain('以前的判断，没有逐次记录。wx_****abc 引流至 内部学习群：驳回');
  });

  it('prints tags in the pasted text as plain letters', async () => {
    const pasted = '<img src="x"><script>alert(1)</script> 加 wx_****abc';
    const snapshot = snapshotOf([
      { text: pasted, has: [['account', pasted]], risks: [{ riskLevel: 'high' }], says: pasted },
    ]);
    const paper = await printed(
      caseOf([], {
        title: pasted,
        analysisSnapshot: snapshot,
        reviewDecisions: [onMessage(1, 'approved', { note: pasted })],
      }),
    );
    expect(paper.querySelector('img, script')).toBeNull();
    expect(headings(paper, 'h1')).toEqual([pasted]);
    expect(paper.querySelector('blockquote')!.textContent).toBe(pasted);
  });

  it('takes the hidden frame away after the print window closes', async () => {
    await printed(judgedCase());
    const frame = document.querySelector('iframe')!;
    expect(frame.getAttribute('aria-hidden')).toBe('true');
    frame.contentWindow!.dispatchEvent(new Event('afterprint'));
    expect(document.querySelector('iframe')).toBeNull();
  });
});
