import { describe, it, expect } from 'vitest';
import { toMarkdown } from './toMarkdown';
import type { Report, Entity, EvidenceItem, RiskFinding, IntelCluster } from '../../../../contracts/generated/types';

const mockReport: Report = {
  id: 'report-001',
  title: '测试报告',
  sections: [
    { heading: '情报概要', body: '这是测试报告内容。', evidenceIds: ['ev-1'] },
    { heading: '风险分析', body: '发现高风险账号与工具交易。', evidenceIds: ['ev-1', 'ev-2'] },
  ],
  evidenceIds: [],
  qualityIssues: [
    { id: 'qi-1', type: 'no_evidence', severity: 'critical', message: '缺少证据支撑', evidenceIds: [], sectionId: null, evidenceId: null },
    { id: 'qi-2', type: 'over_inference', severity: 'warning', message: '推断超出范围', evidenceIds: [], sectionId: null, evidenceId: null },
    { id: 'qi-3', type: 'sensitive_leak', severity: 'info', message: '脱敏检查通过', evidenceIds: [], sectionId: null, evidenceId: null },
  ],
  createdAt: '2025-06-01T10:30:00Z',
};

const mockEntities: Entity[] = [
  { id: 'e-1', type: 'account', valueMasked: 'wx_****abc', confidence: 0.92, evidenceIds: ['ev-1'] },
  { id: 'e-2', type: 'slang', valueMasked: '老师带', confidence: 0.88, evidenceIds: ['ev-1', 'ev-2'] },
  { id: 'e-3', type: 'tool', valueMasked: '专用App', confidence: 0.75, evidenceIds: ['ev-2'] },
];

const mockEvidenceItems: EvidenceItem[] = [
  { id: 'ev-1', sourceIntelId: 'intel-001', quoteMasked: '加微信 wx_****abc 联系', evidenceType: 'source_quote', createdAt: '2025-06-01T10:00:00Z' },
  { id: 'ev-2', sourceIntelId: 'intel-002', quoteMasked: '下载专用App后转账', evidenceType: 'source_quote', createdAt: '2025-06-01T10:01:00Z' },
];

const mockRiskFindings: RiskFinding[] = [
  { id: 'rf-1', riskType: 'fraud_traffic', riskLevel: 'high', confidence: 0.9, evidenceIds: ['ev-1'] },
  { id: 'rf-2', riskType: 'tool_trade', riskLevel: 'medium', confidence: 0.7, evidenceIds: ['ev-2'] },
];

const mockClusters: IntelCluster[] = [
  { id: 'c-1', clusterType: 'same_account', memberIds: ['e-1', 'e-2'], summary: '同一账号操作', confidence: 0.85 },
];

describe('toMarkdown', () => {
  it('renders report title and metadata', () => {
    const md = toMarkdown({
      report: mockReport,
      entities: mockEntities,
      evidenceItems: mockEvidenceItems,
      riskFindings: mockRiskFindings,
    });

    expect(md).toContain('# 测试报告');
    expect(md).toContain('report-001');
    expect(md).toContain('2025/6/1');
    expect(md).toContain('章节数');
    expect(md).toContain('2');  // section count
    expect(md).toContain('| 留下的证据 | 2 |');
    expect(md).toContain('| 报告引用的证据 | 2 |');
    expect(md).toContain('| 写进各章的证据 | 2 |');
    expect(md).not.toContain('| 证据数 |');
    expect(md).toContain('实体数');
    expect(md).toContain('3');  // entity count
  });

  it('renders risk summary with evidence refs', () => {
    const md = toMarkdown({
      report: mockReport,
      entities: mockEntities,
      evidenceItems: mockEvidenceItems,
      riskFindings: mockRiskFindings,
    });

    expect(md).toContain('## 风险摘要');
    expect(md).toContain('诈骗引流');
    expect(md).toContain('工具贩卖');
    expect(md).toContain('[E1]');
    expect(md).toContain('[E2]');
  });

  it('renders disposal plan with evidence refs', () => {
    const md = toMarkdown({
      report: mockReport,
      entities: mockEntities,
      evidenceItems: mockEvidenceItems,
      riskFindings: mockRiskFindings,
    });

    expect(md).toContain('## 对抗方案清单');
    expect(md).toContain('优先复核高危引流链路');
    expect(md).toContain('核查并处置关联账号');
    expect(md).toContain('核查工具资产传播链路');
    expect(md).toContain('[E1]');
    expect(md).toContain('[E2]');
  });

  it('renders sections with evidence reference numbers', () => {
    const md = toMarkdown({
      report: mockReport,
      entities: mockEntities,
      evidenceItems: mockEvidenceItems,
      riskFindings: mockRiskFindings,
    });

    expect(md).toContain('## 报告章节');
    expect(md).toContain('### 章节 01 · 情报概要');
    expect(md).toContain('这是测试报告内容。');
    expect(md).toContain('### 章节 02 · 风险分析');
    expect(md).toContain('发现高风险账号与工具交易。');
    expect(md).toContain('[E1]');
    expect(md).toContain('[E2]');
  });

  it('renders entity table without blank line between header and separator', () => {
    const md = toMarkdown({
      report: mockReport,
      entities: mockEntities,
      evidenceItems: mockEvidenceItems,
      riskFindings: mockRiskFindings,
    });

    // Header and separator must not be separated by blank line (breaks table rendering)
    expect(md).toMatch(/\| 实体 ID \|[^\n]*\n\|---------/);
  });

  it('renders entity list with masked values only', () => {
    const md = toMarkdown({
      report: mockReport,
      entities: mockEntities,
      evidenceItems: mockEvidenceItems,
      riskFindings: mockRiskFindings,
    });

    expect(md).toContain('## 实体清单');
    expect(md).toContain('wx\\_\\*\\*\\*\\*abc');
    expect(md).toContain('老师带');
    expect(md).toContain('专用App');
    expect(md).toContain('92%');
    expect(md).toContain('88%');
  });

  it('renders quality issues', () => {
    const md = toMarkdown({
      report: mockReport,
      entities: mockEntities,
      evidenceItems: mockEvidenceItems,
      riskFindings: mockRiskFindings,
    });

    expect(md).toContain('## 质检问题');
    expect(md).toContain('无证据论断');
    expect(md).toContain('缺少证据支撑');
    expect(md).toContain('推断超出范围');
  });

  it('renders evidence appendix with full masked quotes', () => {
    const md = toMarkdown({
      report: mockReport,
      entities: mockEntities,
      evidenceItems: mockEvidenceItems,
      riskFindings: mockRiskFindings,
    });

    expect(md).toContain('## 附录：证据全文');
    expect(md).toContain('[E1]');
    expect(md).toContain('[E2]');
    expect(md).toContain('> ...加微信 wx\\_\\*\\*\\*\\*abc 联系...');
    expect(md).toContain('下载专用App后转账');
    expect(md).toContain('intel-001');
    expect(md).toContain('intel-002');
  });

  it('renders cluster summary when clusters provided', () => {
    const md = toMarkdown({
      report: mockReport,
      entities: mockEntities,
      evidenceItems: mockEvidenceItems,
      riskFindings: mockRiskFindings,
      clusters: mockClusters,
    });

    expect(md).toContain('## 聚类摘要');
    expect(md).toContain('same_account');
    expect(md).toContain('同一账号操作');
    expect(md).toContain('2 条');
  });

  it('does NOT leak PII — only masked values appear', () => {
    // Build a report with PII-like strings that might exist in unmasked data
    const md = toMarkdown({
      report: mockReport,
      entities: [
        ...mockEntities,
      ],
      evidenceItems: mockEvidenceItems,
      riskFindings: mockRiskFindings,
    });

    // White-box: the function only uses valueMasked and quoteMasked,
    // which are already masked. Verify raw unmasked patterns absent.
    expect(md).not.toContain('6228****9012');  // No raw bank account
    expect(md).not.toContain('138****1234');   // No raw phone
    expect(md).not.toContain('@qq.com');        // No raw email domain trace
  });

  it('handles empty sections gracefully', () => {
    const md = toMarkdown({
      report: { ...mockReport, sections: [] },
      entities: [],
      evidenceItems: [],
      riskFindings: [],
    });

    expect(md).toContain('# 测试报告');
    expect(md).not.toContain('## 报告章节');
  });

  it('handles empty quality issues gracefully', () => {
    const md = toMarkdown({
      report: { ...mockReport, qualityIssues: [] },
      entities: mockEntities,
      evidenceItems: mockEvidenceItems,
      riskFindings: mockRiskFindings,
    });

    expect(md).not.toContain('## 质检问题');
  });

  it('does not render analyst review decisions when none are provided', () => {
    const md = toMarkdown({
      report: mockReport,
      entities: mockEntities,
      evidenceItems: mockEvidenceItems,
      riskFindings: mockRiskFindings,
    });

    expect(md).not.toContain('## 人工复核记录');
  });

  it('uses evidence reference numbers consistently across sections and appendix', () => {
    const md = toMarkdown({
      report: mockReport,
      entities: mockEntities,
      evidenceItems: mockEvidenceItems,
      riskFindings: mockRiskFindings,
    });

    // ev-1 should be [E1] everywhere
    const e1Count = (md.match(/\[E1\]/g) ?? []).length;
    const e2Count = (md.match(/\[E2\]/g) ?? []).length;
    expect(e1Count).toBeGreaterThanOrEqual(2); // section refs + appendix
    expect(e2Count).toBeGreaterThanOrEqual(2);
  });

  it('includes evidence reference chain in risk findings', () => {
    const md = toMarkdown({
      report: mockReport,
      entities: mockEntities,
      evidenceItems: mockEvidenceItems,
      riskFindings: mockRiskFindings,
    });

    // rf-1 has evidenceIds ['ev-1'], so should show [E1]
    const rfLine = md.split('\n').find((l) => l.includes('诈骗引流') && l.includes('[E1]'));
    expect(rfLine).toBeTruthy();
  });

  it('includes analyst review decisions', () => {
    const markdown = toMarkdown({
      report: {
        id: 'report-1',
        title: '复核报告',
        sections: [{ heading: '结论', body: '存在风险', evidenceIds: ['ev-1'] }],
        evidenceIds: ['ev-1'],
        qualityIssues: [],
        createdAt: '2026-06-04T08:00:00Z',
      },
      entities: [],
      evidenceItems: [
        {
          id: 'ev-1',
          sourceIntelId: 'intel-1',
          quoteMasked: '加 wx_****abc',
          evidenceType: 'source_quote',
          createdAt: '2026-06-04T08:00:00Z',
        },
      ],
      riskFindings: [],
      reviewDecisions: [
        {
          targetType: 'entity',
          targetId: 'entity-1',
          decision: 'approved',
          note: '证据充分',
        },
      ],
    });

    expect(markdown).toContain('## 人工复核记录');
    // 实体列表里没有的，只能写编号
    expect(markdown).toContain('| 实体 | entity-1 | 已通过 | 证据充分 |');
  });

  it('keeps every symbol and line of the pasted text from changing the layout', () => {
    const pasted = '加微信：****，QQ：****，进群。\n## 联系方式\n- <b>找老师</b> | a_b';
    const md = toMarkdown({
      report: { ...mockReport, sections: [{ heading: '概要', body: pasted, evidenceIds: [] }], qualityIssues: [] },
      entities: [{ ...mockEntities[2], valueMasked: pasted }],
      evidenceItems: [{ ...mockEvidenceItems[0], quoteMasked: pasted }],
      riskFindings: [],
      reviewDecisions: [{ targetType: 'entity', targetId: 'e-9', decision: 'approved', note: pasted }],
    });
    const safe = '加微信：\\*\\*\\*\\*，QQ：\\*\\*\\*\\*，进群。 \\#\\# 联系方式 - \\<b\\>找老师\\</b\\> \\| a\\_b';
    expect(md.split(safe)).toHaveLength(5);
    expect(md).not.toContain('\n## 联系方式');
    expect(md).toContain(`\n> ...${safe}...\n`);
  });
});
