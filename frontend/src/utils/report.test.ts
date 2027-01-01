import { describe, expect, it } from 'vitest';
import type { EvidenceItem, Report, ReportSection } from '../../../contracts/generated/types';
import { SAMPLE } from '../components/RelationGraph/fixtures';
import { countEvidence, formatReportSectionHeading, isCountOnly, reportChapters, riskSentence, RULE_NOTE, templateNote } from './report';

const evidenceItems: EvidenceItem[] = [
  {
    id: 'ev-1',
    sourceIntelId: 'intel-1',
    quoteMasked: '第一条证据',
    evidenceType: 'source_quote',
    createdAt: '2026-06-09T08:00:00Z',
  },
  {
    id: 'ev-2',
    sourceIntelId: 'intel-2',
    quoteMasked: '第二条证据',
    evidenceType: 'source_quote',
    createdAt: '2026-06-09T08:01:00Z',
  },
  {
    id: 'ev-extra',
    sourceIntelId: 'intel-extra',
    quoteMasked: '未被报告引用的快照证据',
    evidenceType: 'derived',
    createdAt: '2026-06-09T08:02:00Z',
  },
];

const report: Pick<Report, 'sections' | 'evidenceIds'> = {
  evidenceIds: ['ev-1', 'ev-2'],
  sections: [
    { heading: '情报概要', body: '第一段。', evidenceIds: ['ev-1'] },
    { heading: '传播路径', body: '第二段。', evidenceIds: ['ev-1'] },
  ],
};

const chapter = (heading: string, evidenceIds: string[], body = '正文。'): ReportSection => ({ heading, body, evidenceIds });
const outline = (sections: ReportSection[]) => reportChapters(SAMPLE, sections).map(({ id, heading }) => `${id} ${heading}`);

describe('countEvidence', () => {
  it('counts what was kept, what the report cites and what the chapters cite, each within the one before', () => {
    expect(countEvidence(report, evidenceItems)).toEqual({ kept: 3, cited: 2, inChapters: 1 });
  });

  it('counts referenced evidence IDs once even when repeated across sections', () => {
    expect(countEvidence({ evidenceIds: ['ev-1', 'ev-1'], sections: report.sections }, evidenceItems)).toMatchObject({ cited: 1, inChapters: 1 });
  });

  it('does not count missing evidence IDs as resolved unique evidence', () => {
    const reportWithMissingEvidence: Pick<Report, 'sections' | 'evidenceIds'> = {
      evidenceIds: ['ev-1', 'ev-missing'],
      sections: [
        { heading: '情报概要', body: '第一段。', evidenceIds: ['ev-1', 'ev-missing'] },
      ],
    };

    expect(countEvidence(reportWithMissingEvidence, evidenceItems)).toMatchObject({ cited: 1, inChapters: 1 });
  });
});

describe('reportChapters', () => {
  it('does not duplicate section numbering when heading already includes a chapter prefix', () => {
    expect(formatReportSectionHeading({ heading: '章节 02 · 传播路径', body: '', evidenceIds: [] }, 1))
      .toBe('章节 02 · 传播路径');
  });

  it('names the identical chapters after their message and finding, the most serious first, and keeps their ids', () => {
    expect(outline([chapter('风险摘要', ['ev-2']), chapter('风险摘要', ['ev-1'])])).toEqual([
      'section-002 材料 1 · 诈骗引流',
      'section-001 材料 2 · 其他',
    ]);
  });

  it('leaves the headings and the order alone when the report wrote its own', () => {
    expect(outline([chapter('引流', ['ev-2']), chapter('黑话', ['ev-1'])])).toEqual([
      'section-001 章节 01 · 引流',
      'section-002 章节 02 · 黑话',
    ]);
  });

  it('keeps the summary of a large batch on top and turns the raw ids of the details into message numbers', () => {
    expect(outline([
      chapter('风险摘要', ['ev-1']),
      chapter('情报 ri-3 明细', ['ev-3']),
      chapter('情报 ri-1 明细', ['ev-1']),
    ])).toEqual([
      'section-001 章节 01 · 风险摘要',
      'section-003 材料 1 · 诈骗引流',
      'section-002 材料 3 · 没有判出风险',
    ]);
  });

  it('numbers a message without any evidence by its place, when there is one chapter per message', () => {
    expect(outline([chapter('风险摘要', ['ev-1']), chapter('风险摘要', ['ev-2']), chapter('风险摘要', [])])).toEqual([
      'section-001 材料 1 · 诈骗引流',
      'section-002 材料 2 · 其他',
      'section-003 材料 3 · 没有判出风险',
    ]);
  });

  it('keeps the original heading when the message cannot be found', () => {
    expect(outline([chapter('情报 gone 明细', []), chapter('风险摘要', [])])).toEqual([
      'section-001 章节 01 · 情报 gone 明细',
      'section-002 章节 02 · 风险摘要',
    ]);
  });
});

describe('riskSentence', () => {
  it('leads with the most serious finding and counts the rest', () => {
    expect(riskSentence(SAMPLE)).toBe('1 条高危：诈骗引流，材料 1，80%。另外 1 条中危。');
    expect(riskSentence({ ...SAMPLE, riskFindings: [] })).toBe('这批材料没有得出风险结论。');
  });

  it('says how many findings the reviewer rejected', () => {
    expect(riskSentence({ ...SAMPLE, riskFindings: SAMPLE.riskFindings.slice(0, 1) }, 1)).toBe('1 条中危：其他，材料 2，95%。已驳回的 1 条不算在内。');
    expect(riskSentence({ ...SAMPLE, riskFindings: [] }, 2)).toBe('2 条风险结论都已驳回。');
  });
});

describe('templateNote', () => {
  const FALLBACK = '共发现 3 个实体、2 个风险点。';

  it.each([['signed', `判为诈骗引流，中危。${RULE_NOTE}`], ['saved before reports were signed', FALLBACK]])('says so when rules wrote the report, in whole or in part: %s', (_, body) => {
    expect(templateNote({ sections: [chapter('摘要', [])] })).toBeNull();
    expect(templateNote({ sections: [chapter('摘要', [], body)] })).toBe('这份报告由规则写成，没有用大模型。');
    expect(templateNote({ sections: [chapter('摘要', [], body), chapter('摘要', [])] })).toBe('有 1 章由规则写成，其余由大模型写。');
  });

  it('keeps the number of a message that got no verdict, and says so', () => {
    const data = { ...SAMPLE, riskFindings: SAMPLE.riskFindings.filter(({ id }) => id !== 'rf-2') };
    const sections = [chapter('风险摘要', ['ev-1']), chapter('风险摘要', ['ev-2'])];
    expect(reportChapters(data, sections).map(({ heading }) => heading)).toEqual(['材料 2 · 其他', '材料 1 · 没有判出风险']);
  });

  it('keeps the note on each chapter only when a model wrote the others', () => {
    const signed = chapter('甲', [], `没有判出风险。${RULE_NOTE}`);
    const bodies = (...sections: ReportSection[]) => reportChapters(SAMPLE, sections).map(({ section }) => section.body);
    expect(bodies(signed, signed)).toEqual(['没有判出风险。', '没有判出风险。']);
    expect(bodies(signed, chapter('乙', [], '模型写的。'))).toEqual([signed.body, '模型写的。']);
  });

  it('does not count the per-message details, which are always written by rules', () => {
    const detail = chapter('情报 ri-1 明细', [], '该情报源涉及 2 个实体，绑定 1 条证据。');
    expect(isCountOnly(detail.body)).toBe(true);
    expect(templateNote({ sections: [chapter('风险摘要', []), detail] })).toBeNull();
    expect(templateNote({ sections: [chapter('风险摘要', [], FALLBACK), detail] })).toMatch(/这份报告由规则写成/);
  });
});
