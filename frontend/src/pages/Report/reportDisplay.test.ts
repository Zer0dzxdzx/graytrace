import { describe, expect, it } from 'vitest';
import type { EvidenceItem, Report } from '../../../../contracts/generated/types';
import { buildEvidenceMetrics, formatReportSectionHeading } from './reportDisplay';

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
    { heading: '传播路径', body: '第二段。', evidenceIds: ['ev-1', 'ev-2'] },
  ],
};

describe('reportDisplay', () => {
  it('counts only evidence referenced by the report as unique evidence', () => {
    expect(buildEvidenceMetrics(report, evidenceItems)).toEqual({
      uniqueEvidenceCount: 2,
      evidenceReferenceCount: 3,
    });
  });

  it('counts referenced evidence IDs once even when repeated across sections', () => {
    expect(buildEvidenceMetrics(report, evidenceItems).uniqueEvidenceCount).toBe(2);
  });

  it('does not count missing evidence IDs as resolved unique evidence', () => {
    const reportWithMissingEvidence: Pick<Report, 'sections' | 'evidenceIds'> = {
      evidenceIds: ['ev-1', 'ev-missing'],
      sections: [
        { heading: '情报概要', body: '第一段。', evidenceIds: ['ev-1', 'ev-missing'] },
      ],
    };

    expect(buildEvidenceMetrics(reportWithMissingEvidence, evidenceItems)).toEqual({
      uniqueEvidenceCount: 1,
      evidenceReferenceCount: 2,
    });
  });

  it('does not duplicate section numbering when heading already includes a chapter prefix', () => {
    expect(formatReportSectionHeading({ heading: '章节 02 · 传播路径', body: '', evidenceIds: [] }, 1))
      .toBe('章节 02 · 传播路径');
  });
});
