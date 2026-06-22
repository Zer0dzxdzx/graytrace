import { describe, expect, it } from 'vitest';
import type { Entity, EvidenceItem, Report, RiskFinding } from '../../../../contracts/generated/types';
import { toPrintHtml } from './toPrintHtml';

const report: Report = {
  id: 'report-print-001',
  title: '打印报告',
  sections: [{ heading: '风险摘要', body: '存在引流风险。', evidenceIds: ['ev-1'] }],
  evidenceIds: ['ev-1'],
  qualityIssues: [],
  createdAt: '2026-06-08T08:00:00Z',
};

const entities: Entity[] = [
  {
    id: 'entity-account',
    type: 'account',
    valueMasked: 'wx_****abc',
    confidence: 0.91,
    evidenceIds: ['ev-1'],
  },
];

const evidenceItems: EvidenceItem[] = [
  {
    id: 'ev-1',
    sourceIntelId: 'intel-1',
    quoteMasked: '加 wx_****abc 进群',
    evidenceType: 'source_quote',
    createdAt: '2026-06-08T08:00:00Z',
  },
];

const riskFindings: RiskFinding[] = [
  {
    id: 'risk-1',
    riskType: 'fraud_traffic',
    riskLevel: 'high',
    confidence: 0.9,
    evidenceIds: ['ev-1'],
  },
];

describe('toPrintHtml', () => {
  it('includes disposal plan actions in printable output', () => {
    const html = toPrintHtml({
      report,
      entities,
      evidenceItems,
      riskFindings,
    });

    expect(html).toContain('对抗方案清单');
    expect(html).toContain('优先复核高危引流链路');
    expect(html).toContain('核查并处置关联账号');
    expect(html).toContain('[E1]');
  });

  it('uses explicit evidence metrics in printable metadata', () => {
    const html = toPrintHtml({
      report: {
        ...report,
        sections: [
          { heading: '风险摘要', body: '存在引流风险。', evidenceIds: ['ev-1'] },
          { heading: '处置建议', body: '建议复核账号。', evidenceIds: ['ev-1'] },
        ],
      },
      entities,
      evidenceItems,
      riskFindings,
    });

    expect(html).toContain('<td>唯一证据数</td><td>1</td>');
    expect(html).toContain('<td>证据引用次数</td><td>2</td>');
    expect(html).not.toContain('<td>证据数</td>');
  });

  it('renders numbered section headings in printable output', () => {
    const html = toPrintHtml({
      report,
      entities,
      evidenceItems,
      riskFindings,
    });

    expect(html).toContain('<h3>章节 01 · 风险摘要</h3>');
  });
});
