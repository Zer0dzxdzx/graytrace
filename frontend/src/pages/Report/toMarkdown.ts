// TODO: shared structure logic with toPrintHtml.ts — extract common data assembly, keep format-specific rendering
import type {
  Report,
  Entity,
  IntelCluster,
  EvidenceItem,
  RiskFinding,
} from '../../../../contracts/generated/types';
import { ENTITY_TYPE_LABELS } from '../../components/RelationGraph/graphConfig';
import { ENTITY_TYPE_META, RISK_TYPE_META, RISK_LEVEL_META, QUALITY_ISSUE_META } from '../../constants/colors';
import { buildDisposalPlan, priorityLabel } from './disposalPlan';
import { buildEvidenceMetrics, formatReportSectionHeading } from './reportDisplay';

export interface ToMarkdownInput {
  report: Report;
  entities: Entity[];
  clusters?: IntelCluster[] | null;
  evidenceItems: EvidenceItem[];
  riskFindings: RiskFinding[];
  reviewDecisions?: ReviewDecisionForMarkdown[];
}

export interface ReviewDecisionForMarkdown {
  targetType: 'entity' | 'risk' | 'relation';
  targetId: string;
  decision: 'approved' | 'rejected' | 'corrected';
  note?: string;
  correctedValueMasked?: string | null;
}

/** Escape pipe characters in table cell content. */
function escPipe(text: string): string {
  return text.replace(/\|/g, '\\|');
}

export function toMarkdown(input: ToMarkdownInput): string {
  const { report, entities, clusters, evidenceItems, riskFindings } = input;

  // Global evidence index -> [E1], [E2], ...
  const evidenceIndex = new Map<string, number>();
  evidenceItems.forEach((ev, i) => evidenceIndex.set(ev.id, i + 1));
  const evidenceMetrics = buildEvidenceMetrics(report, evidenceItems);

  const lines: string[] = [];

  // -- Title + Metadata ----------------------------------
  lines.push(`# ${report.title}`, '');
  lines.push('| 字段 | 值 |');
  lines.push('|------|-----|');
  lines.push(`| Report ID | \`${report.id}\` |`);
  lines.push(
    `| 创建时间 | ${report.createdAt ? new Date(report.createdAt).toLocaleString('zh-CN') : '-'} |`,
  );
  lines.push(`| 章节数 | ${report.sections.length} |`);
  lines.push(`| 唯一证据数 | ${evidenceMetrics.uniqueEvidenceCount} |`);
  lines.push(`| 证据引用次数 | ${evidenceMetrics.evidenceReferenceCount} |`);
  lines.push(`| 实体数 | ${entities.length} |`);
  lines.push(`| 风险研判数 | ${riskFindings.length} |`);
  if (clusters && clusters.length > 0) {
    lines.push(`| 聚类数 | ${clusters.length} |`);
  }
  lines.push('');

  // -- Risk Summary --------------------------------------
  if (riskFindings.length > 0) {
    lines.push('## 风险摘要', '');
    for (const rf of riskFindings) {
      const rtMeta = RISK_TYPE_META[rf.riskType];
      const rlMeta = RISK_LEVEL_META[rf.riskLevel];
      const riskLabel = rtMeta?.label ?? rf.riskType;
      const levelLabel = rlMeta?.label ?? rf.riskLevel;
      const refs = rf.evidenceIds
        .filter((id) => evidenceIndex.has(id))
        .map((id) => `[E${evidenceIndex.get(id)}]`)
        .join(' ');
      lines.push(
        `- **${riskLabel}** (${levelLabel}) 置信度 ${Math.round(rf.confidence * 100)}% ${refs}`,
      );
    }
    lines.push('');
  }

  // -- Disposal Plan -------------------------------------
  const disposalPlan = buildDisposalPlan({ entities, evidenceItems, riskFindings });
  if (disposalPlan.length > 0) {
    lines.push('## 对抗方案清单', '');
    lines.push('| 优先级 | 处置动作 | 对象 | 原因 | 证据 |');
    lines.push('|--------|----------|------|------|------|');
    for (const item of disposalPlan) {
      const refs = item.evidenceIds
        .filter((id) => evidenceIndex.has(id))
        .map((id) => `[E${evidenceIndex.get(id)}]`)
        .join(' ');
      lines.push(
        `| ${priorityLabel(item.priority)} | ${escPipe(item.action)} | ${escPipe(item.targetLabel)} | ${escPipe(item.reason)} | ${refs || '-'} |`,
      );
    }
    lines.push('');
  }

  // -- Sections ------------------------------------------
  if (report.sections.length > 0) {
    lines.push('## 报告章节', '');
    for (const [idx, section] of report.sections.entries()) {
      lines.push(`### ${formatReportSectionHeading(section, idx)}`, '');
      lines.push(section.body, '');
      const evIds = section.evidenceIds ?? [];
      if (evIds.length > 0) {
        const refs = evIds
          .filter((id) => evidenceIndex.has(id))
          .map((id) => `[E${evidenceIndex.get(id)}]`)
          .join(' ');
        lines.push(`*证据引用：${refs}*`, '');
      }
    }
  }

  // -- Entity List ---------------------------------------
  if (entities.length > 0) {
    lines.push('## 实体清单', '');
    lines.push('| 实体 ID | 类型 | 脱敏值 | 置信度 |');
    lines.push('|---------|------|--------|--------|');
    for (const e of entities) {
      const typeLabel = ENTITY_TYPE_LABELS[e.type] ?? ENTITY_TYPE_META[e.type]?.label ?? e.type;
      lines.push(
        `| \`${e.id}\` | ${escPipe(typeLabel)} | ${escPipe(e.valueMasked)} | ${Math.round(e.confidence * 100)}% |`,
      );
    }
    lines.push('');
  }

  // -- Cluster Summary -----------------------------------
  if (clusters && clusters.length > 0) {
    lines.push('## 聚类摘要', '');
    for (const c of clusters) {
      lines.push(
        `- **${c.clusterType}** (${c.memberIds.length} 条) — ${c.summary} (置信度 ${Math.round(c.confidence * 100)}%)`,
      );
    }
    lines.push('');
  }

  // -- Quality Issues ------------------------------------
  if (report.qualityIssues && report.qualityIssues.length > 0) {
    lines.push('## 质检问题', '');
    for (const qi of report.qualityIssues) {
      const meta = QUALITY_ISSUE_META[qi.type];
      const label = meta?.label ?? qi.type;
      lines.push(
        `- **[${label}]** (${qi.severity}) ${qi.message}`,
      );
    }
    lines.push('');
  }

  // -- Analyst Review Decisions -------------------------
  if (input.reviewDecisions && input.reviewDecisions.length > 0) {
    lines.push('## 人工复核记录', '');
    lines.push('| 对象 | ID | 决策 | 备注 |');
    lines.push('|------|----|------|------|');
    for (const decision of input.reviewDecisions) {
      lines.push(
        `| ${decision.targetType} | \`${decision.targetId}\` | ${decision.decision} | ${escPipe(decision.note ?? '')} |`,
      );
    }
    lines.push('');
  }

  // -- Appendix: Evidence Items --------------------------
  if (evidenceItems.length > 0) {
    lines.push('## 附录：证据全文', '');
    for (const ev of evidenceItems) {
      const idx = evidenceIndex.get(ev.id) ?? '?';
      lines.push(`### [E${idx}] ${ev.evidenceType}`, '');
      lines.push(`> ...${ev.quoteMasked}...`, '');
      lines.push(`- 来源情报：\`${ev.sourceIntelId}\``);
      lines.push(`- 证据类型：${ev.evidenceType}`);
      lines.push(`- 创建时间：${new Date(ev.createdAt).toLocaleString('zh-CN')}`);
      lines.push('');
    }
  }

  return lines.join('\n');
}
