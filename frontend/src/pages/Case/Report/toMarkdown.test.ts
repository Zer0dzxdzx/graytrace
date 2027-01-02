import { describe, expect, it } from 'vitest';
import type { QualityIssue } from '../../../../../contracts/generated/types';
import type { AnalysisCase } from '../../../api/cases';
import { caseOf, onMessage, snapshotOf, WITH_FAILED } from '../../../case/fixtures';
import { RULE_NOTE } from '../../../utils/report';
import { caseWithout, judgedCase, MESSAGES, reportOf, snapshotWith } from '../shared/fixtures';
import { toMarkdown } from './toMarkdown';

const markdownOf = (item: AnalysisCase) => toMarkdown(reportOf(item).report);
/** 转义的斜杠去掉以后再比，读着清楚 */
const plain = (item: AnalysisCase) => markdownOf(item).replaceAll('\\', '');
const partOf = (markdown: string, heading: string) =>
  markdown.split(/^## /m).find((part) => part.startsWith(`${heading}\n`));

const issue = (
  id: string,
  severity: QualityIssue['severity'],
  message: string,
  sectionId?: string,
): QualityIssue => ({ id, type: 'no_evidence', severity, message, evidenceIds: [], sectionId });
function withIssues(...qualityIssues: QualityIssue[]) {
  const snapshot = snapshotWith();
  return judgedCase({
    analysisSnapshot: { ...snapshot, report: { ...snapshot.report!, qualityIssues } },
  });
}

describe('toMarkdown', () => {
  it('starts with the title of the case, the summary and every count', () => {
    const markdown = plain(judgedCase());
    expect(markdown).toMatch(
      /^# 学习群引流\n\n5 条材料里有 2 条有风险：1 条高危、1 条中危。\n\n确认风险 2 条，误报 1 条，没确认 0 条，没看过 2 条。/,
    );
    expect(markdown).toContain('没看过的 2 条，系统没发现风险，不等于安全。');
    expect(partOf(markdown, '怎么来的')).toContain('报告编号 rpt-1，生成于');
  });

  it('says it is a draft, and how many are open, while something is not judged', () => {
    const markdown = plain(judgedCase({ reviewDecisions: [onMessage(3, 'approved')] }));
    expect(markdown).toMatch(/^# 学习群引流（草稿）\n\n已确认 1 条，还有 2 条没确认，没写进报告。/);
    expect(markdown).toContain('没确认 2 条');
  });

  it('names the messages that were not analysed, apart from those without a risk', () => {
    const markdown = plain(caseOf(WITH_FAILED, { reviewDecisions: [onMessage(3, 'approved')] }));
    expect(markdown).toContain('没确认 0 条，没看过 1 条，没分析成 1 条。');
    expect(markdown).toContain('材料 2 没分析成，没有结果，不等于安全。');
  });

  it('does not say that no risk was found in a message it never analysed', () => {
    const chapter = partOf(
      plain(caseOf(WITH_FAILED, { reviewDecisions: [onMessage(2, 'approved')] })),
      '确认的风险',
    )!;
    expect(chapter).toContain('系统没分析成，审核员看过后补上的。');
    expect(chapter).toContain('- 认出的对象：没分析成');
    expect(chapter).not.toMatch(/没发现风险|没找到|没有连出/);
  });

  it('writes one chapter for each confirmed message, the most serious first, and nothing of the others', () => {
    const markdown = plain(judgedCase());
    expect(markdown.match(/^### .*$/gm)).toEqual([
      '### 材料 3，诈骗引流，高危',
      '### 材料 1，诈骗引流，中危',
    ]);
    expect(partOf(markdown, '确认的风险')).toContain('材料 3 的说明。');
    expect(markdown).not.toContain('材料 5 的说明');
    expect(markdown).not.toContain(RULE_NOTE);
  });

  it('gives each chapter its own sentence once, with objects, relations, source, judgement and confidence', () => {
    const snapshot = snapshotWith({ messageOrigins: [null, null, '巡查表第 4 行', null, null] });
    const [first] = partOf(plain(judgedCase({ analysisSnapshot: snapshot })), '确认的风险')!.split(
      '### 材料 1',
    );
    expect(first).toContain('> 老师带着做首单，加 wx_****teach31 进群。');
    expect(first).toContain(
      '- 认出的对象：wx_****teach31（账号）、某个群（没写名字）、600 元（金额）',
    );
    expect(first).toContain('- 连线：wx_****teach31 交易途径 600 元');
    // 原话上面已经引了，不再摘一遍
    expect(first.match(/老师带着做首单/g)).toHaveLength(1);
    expect(first).toContain('- 出处：巡查表第 4 行');
    expect(first).toContain('- 判断：确认风险');
    expect(first).toContain('- 系统给的可信度：95%');
  });

  it('puts what has to be handed over in a table, with a reason and the messages it comes from', () => {
    const table = partOf(markdownOf(judgedCase()), '要交出去的')!;
    // 表头和分隔线之间空一行，表格就画不出来
    expect(table).toContain(
      '| 对象 | 类型 | 做什么 | 为什么 | 出自 |\n| --- | --- | --- | --- | --- |\n',
    );
    expect(table.replaceAll('\\', '')).toContain(
      '| wx_****teach31 | 账号 | 查收款方式 | 这个号和一笔钱连着，查它怎么收款，再看它还在哪里出现过 | 材料 3 |',
    );
    expect(partOf(plain(judgedCase()), '要看原文的')).toContain(
      '- 材料 3，某个群：原话只写了「进群」，没说是哪个群',
    );
  });

  it('lists the failed checks with the place each is about, and says so when there is none', () => {
    const markdown = plain(
      withIssues(
        issue('q1', 'critical', '章节「风险摘要」里的摘录对不上', 'section-003'),
        issue('q2', 'info', '可以写得再清楚些'),
        issue('q3', 'warning', '少一条证据', 'section-005'),
      ),
    );
    const part = partOf(markdown, '质检')!;
    expect(part).toContain('1 处要看。没写进报告的部分还有 1 处。');
    expect(part).toMatch(/材料 3.*摘录对不上/);
    expect(part).toContain('可以写得再清楚些');
    expect(partOf(plain(judgedCase()), '质检')).toContain('没发现问题。');
  });

  it('records each decision with its time and reason, and keeps older ones apart', () => {
    const at = '2026-06-01T09:00:00Z';
    const item = judgedCase({
      reviewDecisions: [
        {
          targetType: 'risk',
          targetId: 'm1-risk1',
          decision: 'approved',
          createdAt: at,
          note: '证据充分',
        },
        onMessage(5, 'rejected'),
      ],
      events: [
        {
          seq: 1,
          at,
          action: 'decided',
          targetType: 'message',
          targetId: 'm5',
          decision: 'rejected',
          reason: 'evidence',
        },
      ],
    });
    const part = partOf(plain(item), '处理记录')!;
    expect(part).toMatch(/- \d+ 月 \d+ 日 \d\d:\d\d，材料 5：待确认，改为误报，证据不够/);
    expect(part).toContain('以前的判断，没有逐次记录。\n\n- 材料 1 的诈骗引流：通过，证据充分');
    expect(part).not.toMatch(/approved|rejected|m1-risk1/);
  });

  it('leaves out the parts there is nothing for', () => {
    const snapshot = snapshotWith();
    const markdown = plain(
      judgedCase({
        analysisSnapshot: { ...snapshot, report: null },
        reviewDecisions: [],
        events: [],
      }),
    );
    expect(markdown.match(/^## .*$/gm)).toBeNull();
    expect(markdown).toContain('这次分析没有写出说明');
  });

  it('leaves out the groups the system guessed, since nobody has checked them', () => {
    const clusters = [
      {
        id: 'c-1',
        clusterType: 'same_account',
        memberIds: ['m1', 'm3'],
        summary: '同一账号操作',
        confidence: 0.85,
      },
    ];
    expect(
      markdownOf(
        judgedCase({
          analysisSnapshot: { ...snapshotWith(), clusters } as AnalysisCase['analysisSnapshot'],
        }),
      ),
    ).not.toContain('同一账号操作');
  });

  it('writes the masked value and never the backend id of a message, finding or piece of evidence', () => {
    const markdown = markdownOf(judgedCase());
    expect(markdown).toContain('wx\\_\\*\\*\\*\\*teach31');
    expect(markdown).not.toMatch(/\b(m|ev|raw)\d\b|risk1|entity-/);
  });

  it('keeps every symbol and line of the pasted text from changing the layout', () => {
    const pasted =
      '加微信：****，QQ：****，进群。\n## 联系方式\n- <b>找老师</b> | a_b https://a.example';
    const safe =
      '加微信：\\*\\*\\*\\*，QQ：\\*\\*\\*\\*，进群。 \\#\\# 联系方式 - \\<b\\>找老师\\</b\\> \\| a\\_b https\\://a.example';
    const snapshot = snapshotOf([
      {
        text: pasted,
        has: [['contact', `${pasted}x`]],
        risks: [{ riskLevel: 'high' }],
        says: `${pasted}${RULE_NOTE}`,
      },
    ]);
    const markdown = markdownOf(
      caseOf([], {
        title: pasted,
        analysisSnapshot: snapshot,
        reviewDecisions: [onMessage(1, 'approved', { note: pasted })],
      }),
    );
    expect(markdown.split('\n')[0]).toBe(`# ${safe}`);
    expect(markdown).toContain(`\n> ${safe}\n`);
    expect(markdown).toContain(`| ${safe}x | 联系方式 |`);
    expect(markdown).not.toContain('\n## 联系方式');
    expect(markdown).not.toContain('<b>');
  });

  it('says under each text that still names an object that it was taken off by hand', () => {
    const markdown = plain(caseWithout('wx_****teach31'));
    const line = '人工去掉了 wx_****teach31。';
    expect(partOf(markdown, '总述')).toContain(`的话术很像。\n\n${line}`);
    expect(partOf(markdown, '确认的风险')).toContain(`材料 3 的说明。\n\n${line}\n\n> 老师`);
    expect(partOf(markdown, '要交出去的')).not.toContain('wx_****teach31');
  });

  it('adds what a person found, marked as added by hand', () => {
    const markdown = plain(
      judgedCase({ reviewDecisions: [...judgedCase().reviewDecisions, onMessage(4, 'approved')] }),
    );
    expect(markdown).toContain('### 材料 4，人工补上');
    expect(markdown).toContain('系统没发现风险，审核员看过后补上的。');
    expect(markdown).toContain('确认风险里有 1 条是人工补上的。');
    expect(markdown).toContain(MESSAGES[3].text);
  });
});
