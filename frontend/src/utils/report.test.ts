import { describe, expect, it } from 'vitest';
import type { ReportSection } from '../../../contracts/generated/types';
import { SAMPLE } from '../components/RelationGraph/fixtures';
import { isCountOnly, reportChapters, RULE_NOTE, templateNote } from './report';

const chapter = (heading: string, evidenceIds: string[], body = '正文。'): ReportSection => ({
  heading,
  body,
  evidenceIds,
});
/** 章节编号，写的是哪条材料，和它的结论 */
const outline = (sections: ReportSection[], data = SAMPLE) =>
  reportChapters(data, sections).map(({ id, number, finding }) =>
    [id, number && `材料 ${number}`, finding?.id].filter(Boolean).join(' '),
  );

describe('reportChapters', () => {
  it('finds the message and the finding of chapters with the same heading, puts the most serious first, and keeps their ids', () => {
    expect(outline([chapter('风险摘要', ['ev-2']), chapter('风险摘要', ['ev-1'])])).toEqual([
      'section-002 材料 1 rf-2',
      'section-001 材料 2 rf-1',
    ]);
  });

  it('leaves the order alone when the report chose its own chapters', () => {
    expect(outline([chapter('引流', ['ev-2']), chapter('黑话', ['ev-1'])])).toEqual([
      'section-001',
      'section-002',
    ]);
  });

  it('keeps the summary of a large batch on top and turns the raw ids of the details into message numbers', () => {
    expect(
      outline([
        chapter('风险摘要', ['ev-1']),
        chapter('情报 ri-3 明细', ['ev-3']),
        chapter('情报 ri-1 明细', ['ev-1']),
      ]),
    ).toEqual(['section-001', 'section-003 材料 1 rf-2', 'section-002 材料 3']);
  });

  it('numbers a message without any evidence by its place, when there is one chapter per message', () => {
    expect(
      outline([
        chapter('风险摘要', ['ev-1']),
        chapter('风险摘要', ['ev-2']),
        chapter('风险摘要', []),
      ]),
    ).toEqual(['section-001 材料 1 rf-2', 'section-002 材料 2 rf-1', 'section-003 材料 3']);
  });

  it('gives no number when the message cannot be found', () => {
    expect(outline([chapter('情报 gone 明细', []), chapter('风险摘要', [])])).toEqual([
      'section-001',
      'section-002',
    ]);
  });

  it('keeps the number of a message that got no verdict', () => {
    const data = { ...SAMPLE, riskFindings: SAMPLE.riskFindings.filter(({ id }) => id !== 'rf-2') };
    const sections = [chapter('风险摘要', ['ev-1']), chapter('风险摘要', ['ev-2'])];
    expect(outline(sections, data)).toEqual(['section-002 材料 2 rf-1', 'section-001 材料 1']);
  });
});

describe('templateNote', () => {
  const FALLBACK = '共发现 3 个实体、2 个风险点。';

  it.each([
    ['signed', `判为诈骗引流，中危。${RULE_NOTE}`],
    ['saved before reports were signed', FALLBACK],
  ])('says so when rules wrote the report, in whole or in part: %s', (_, body) => {
    expect(templateNote({ sections: [chapter('摘要', [])] })).toBeNull();
    expect(templateNote({ sections: [chapter('摘要', [], body)] })).toBe(
      '这份报告由规则写成，没有用大模型。',
    );
    expect(templateNote({ sections: [chapter('摘要', [], body), chapter('摘要', [])] })).toBe(
      '有 1 章由规则写成，其余由大模型写。',
    );
  });

  it('keeps the note on each chapter only when a model wrote the others', () => {
    const signed = chapter('甲', [], `没有判出风险。${RULE_NOTE}`);
    const bodies = (...sections: ReportSection[]) =>
      reportChapters(SAMPLE, sections).map(({ section }) => section.body);
    expect(bodies(signed, signed)).toEqual(['没有判出风险。', '没有判出风险。']);
    expect(bodies(signed, chapter('乙', [], '模型写的。'))).toEqual([signed.body, '模型写的。']);
  });

  it('does not count the per-message details, which are always written by rules', () => {
    const detail = chapter('情报 ri-1 明细', [], '该情报源涉及 2 个实体，绑定 1 条证据。');
    expect(isCountOnly(detail.body)).toBe(true);
    expect(templateNote({ sections: [chapter('风险摘要', []), detail] })).toBeNull();
    expect(templateNote({ sections: [chapter('风险摘要', [], FALLBACK), detail] })).toMatch(
      /这份报告由规则写成/,
    );
  });
});
