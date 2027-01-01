import { describe, expect, it } from 'vitest';
import type { Entity, EvidenceItem, Report, RiskFinding } from '../../../../contracts/generated/types';
import { SAMPLE } from '../../components/RelationGraph/fixtures';
import type { ReviewDecision } from '../../api/cases';
import { toMarkdown } from './toMarkdown';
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

    expect(html).toContain('<td>留下的证据</td><td>1</td>');
    expect(html).toContain('<td>报告引用的证据</td><td>1</td>');
    expect(html).toContain('<td>写进各章的证据</td><td>1</td>');
    expect(html).not.toContain('<td>证据数</td>');
  });

  it('prints a failed quality check with its label, severity and message', () => {
    const html = toPrintHtml({
      report: {
        ...report,
        qualityIssues: [
          { id: 'q-1', type: 'no_evidence', severity: 'warning', message: '章节 <一> 未引用有效证据', evidenceIds: [] },
          { id: 'q-2', type: 'sensitive_leak', severity: 'info', message: '脱敏检查通过', evidenceIds: [] },
        ],
      },
      entities,
      evidenceItems,
      riskFindings,
    });

    expect(html).toContain('<strong>[无证据论断]</strong> (warning) 章节 &lt;一&gt; 未引用有效证据');
    expect(html).toContain('<strong>[敏感泄漏]</strong> (info) 脱敏检查通过');
    // 只有没通过的那条画虚线和叉
    expect(html.match(/<svg/g)).toHaveLength(1);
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

  it('names the chapters by message like the page does, in the same order, and says when a rule template wrote them', () => {
    const input = {
      ...SAMPLE,
      report: {
        ...SAMPLE.report!,
        sections: ['ev-2', 'ev-1'].map((id) => ({ heading: '风险摘要', body: '共发现 5 个实体、2 个风险点。', evidenceIds: [id] })),
      },
    };
    const html = toPrintHtml(input);
    const md = toMarkdown(input);

    expect(html.match(/<h3>材料[^<]*/g)).toEqual(['<h3>材料 1 · 诈骗引流（高危，80%）', '<h3>材料 2 · 其他（中危，95%）']);
    expect(md.match(/^### 材料.*$/gm)).toEqual(['### 材料 1 · 诈骗引流（高危，80%）', '### 材料 2 · 其他（中危，95%）']);
    for (const text of [html, md]) expect(text).toContain('这份报告由规则写成');
  });

  it('shows what the reviewer decided: rejected items are marked and leave the action list', () => {
    const decide = (targetType: ReviewDecision['targetType'], targetId: string, decision: ReviewDecision['decision'], note = '') => ({ targetType, targetId, decision, note });
    const input = {
      ...SAMPLE,
      report: { ...SAMPLE.report!, sections: ['ev-1', 'ev-2'].map((id) => ({ heading: '风险摘要', body: '正文。', evidenceIds: [id] })) },
      riskFindings: [...SAMPLE.riskFindings, { id: 'rf-3', riskType: 'tool_trade' as const, riskLevel: 'medium' as const, confidence: 0.7, evidenceIds: ['ev-1', 'ev-3'] }],
      reviewDecisions: [decide('risk', 'rf-2', 'rejected', '客服号'), decide('risk', 'rf-1', 'approved'), decide('entity', 'e-3', 'rejected'), decide('relation', 'r-1', 'rejected')],
    };
    const html = toPrintHtml(input);
    const md = toMarkdown(input).replaceAll('\\', '');
    const between = (text: string, from: string, to: string) => text.slice(text.indexOf(from), text.indexOf(to));

    for (const plan of [between(html, '对抗方案清单', '报告章节'), between(md, '对抗方案清单', '报告章节')]) {
      expect(plan).toContain('工具贩卖 / 中危');
      expect(plan).toContain('账号：wx_****abc');
      expect(plan).not.toContain('诈骗引流');
      expect(plan).not.toContain('群控软件');
    }
    expect(md).toContain('| 风险研判数 | 3，其中 1 条已驳回 |');
    expect(md).toContain('- **诈骗引流** (高危) 置信度 80%，已驳回 [E1]');
    expect(md).toContain('### 材料 1 · 诈骗引流（高危，80%，已驳回）');
    expect(html).toContain('<h3>材料 2 · 其他（中危，95%，已通过）</h3>');
    expect(md).toContain('| 工具 | 群控软件（已驳回） |');
    const records = [
      ['风险', '诈骗引流，材料 1，高危', '已驳回', '客服号'],
      ['风险', '其他，材料 2，中危', '已通过', ''],
      ['实体', '工具：群控软件', '已驳回', ''],
      ['关系', 'wx_****abc 引流至 福利群', '已驳回', ''],
    ];
    for (const record of records) {
      expect(md).toContain(`| ${record.join(' | ')} |`);
      expect(html).toContain(`<tr>${record.map((cell) => `<td>${cell}</td>`).join('')}</tr>`);
    }
    for (const text of [html, md]) expect(text).not.toMatch(/rejected|approved|rf-2/);
  });
});
