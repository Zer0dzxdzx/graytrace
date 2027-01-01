// TODO: shared structure logic with toPrintHtml.ts — extract common data assembly, keep format-specific rendering
import type {
  CleanIntel,
  Report,
  Entity,
  IntelCluster,
  EvidenceItem,
  Relation,
  RiskFinding,
} from '../../../../contracts/generated/types';
import type { ReviewDecision } from '../../api/cases';
import { ENTITY_TYPE_LABELS } from '../../constants/entities';
import { RISK_TYPE_META, RISK_LEVEL_META, QUALITY_ISSUE_META } from '../../constants/colors';
import { findingGrade } from '../../components/RelationGraph/model';
import { buildDisposalPlan, priorityLabel } from './disposalPlan';
import { evidenceTypeLabel } from './reportDisplay';
import { applyDecisions, BEFORE_REVIEW_NOTE } from './reviewed';
import { countEvidence, EVIDENCE_COUNT_LABELS, reportChapters, templateNote } from '../../utils/report';

export interface ToMarkdownInput {
  report: Report;
  /** 用来写出每一章是哪条材料 */
  cleanIntels?: CleanIntel[];
  entities: Entity[];
  clusters?: IntelCluster[] | null;
  evidenceItems: EvidenceItem[];
  riskFindings: RiskFinding[];
  /** 复核记录里的关系要靠它写出名称 */
  relations?: Relation[];
  reviewDecisions?: ReviewDecision[];
}

/** 原文里的符号会被当成排版：打码的 **** 整个消失，# 开头的一行变成标题。所以先转义，再压成一行。 */
function md(text: string): string {
  return text.trim().replace(/[\\`*_[\]<>#|~&]/g, '\\$&').replace(/\s*\n\s*/g, ' ');
}

export function toMarkdown(input: ToMarkdownInput): string {
  const { report, cleanIntels = [], entities, clusters, evidenceItems, riskFindings } = input;

  // Global evidence index -> [E1], [E2], ...
  const evidenceIndex = new Map<string, number>();
  evidenceItems.forEach((ev, i) => evidenceIndex.set(ev.id, i + 1));
  const counts = countEvidence(report, evidenceItems);
  const { kept, rejectedRisks, verdictOf, records } = applyDecisions(
    { cleanIntels, entities, relations: input.relations ?? [], evidenceItems, riskFindings },
    input.reviewDecisions ?? [],
  );

  const lines: string[] = [];

  // -- Title + Metadata ----------------------------------
  lines.push(`# ${md(report.title)}`, '');
  lines.push('| 字段 | 值 |');
  lines.push('|------|-----|');
  lines.push(`| 报告编号 | \`${report.id}\` |`);
  lines.push(
    `| 创建时间 | ${report.createdAt ? new Date(report.createdAt).toLocaleString('zh-CN') : '-'} |`,
  );
  lines.push(`| 章节数 | ${report.sections.length} |`);
  for (const key of ['kept', 'cited', 'inChapters'] as const) lines.push(`| ${EVIDENCE_COUNT_LABELS[key]} | ${counts[key]} |`);
  lines.push(`| 实体数 | ${entities.length} |`);
  lines.push(`| 风险研判数 | ${riskFindings.length}${rejectedRisks > 0 ? `，其中 ${rejectedRisks} 条已驳回` : ''} |`);
  if (clusters && clusters.length > 0) {
    lines.push(`| 聚类数 | ${clusters.length} |`);
  }
  lines.push('');
  const templated = templateNote(report);
  if (templated) lines.push(`> ${templated}`, '');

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
      const verdict = verdictOf('risk', rf.id);
      lines.push(
        `- **${riskLabel}** (${levelLabel}) 置信度 ${Math.round(rf.confidence * 100)}%${verdict ? `，${verdict}` : ''} ${refs}`,
      );
    }
    lines.push('');
  }

  // -- Disposal Plan -------------------------------------
  const disposalPlan = buildDisposalPlan(kept);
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
        `| ${priorityLabel(item.priority)} | ${md(item.action)} | ${md(item.targetLabel)} | ${md(item.reason)} | ${refs || '-'} |`,
      );
    }
    lines.push('');
  }

  // -- Sections ------------------------------------------
  if (report.sections.length > 0) {
    lines.push('## 报告章节', '');
    if (rejectedRisks > 0) lines.push(`> ${BEFORE_REVIEW_NOTE}`, '');
    for (const { section, heading, finding } of reportChapters({ cleanIntels, evidenceItems, riskFindings }, report.sections)) {
      const verdict = finding && verdictOf('risk', finding.id);
      lines.push(`### ${md(heading)}${finding ? `（${findingGrade(finding)}${verdict ? `，${verdict}` : ''}）` : ''}`, '');
      lines.push(md(section.body), '');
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
      const typeLabel = ENTITY_TYPE_LABELS[e.type] ?? e.type;
      const verdict = verdictOf('entity', e.id);
      lines.push(
        `| \`${e.id}\` | ${md(typeLabel)} | ${md(e.valueMasked)}${verdict ? `（${verdict}）` : ''} | ${Math.round(e.confidence * 100)}% |`,
      );
    }
    lines.push('');
  }

  // -- Cluster Summary -----------------------------------
  if (clusters && clusters.length > 0) {
    lines.push('## 聚类摘要', '');
    for (const c of clusters) {
      lines.push(
        `- **${c.clusterType}** (${c.memberIds.length} 条) — ${md(c.summary)} (置信度 ${Math.round(c.confidence * 100)}%)`,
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
        `- **[${label}]** (${qi.severity}) ${md(qi.message)}`,
      );
    }
    lines.push('');
  }

  // -- Analyst Review Decisions -------------------------
  if (records.length > 0) {
    lines.push('## 人工复核记录', '');
    lines.push('| 类型 | 对象 | 结果 | 备注 |');
    lines.push('|------|------|------|------|');
    for (const record of records) lines.push(`| ${record.map(md).join(' | ')} |`);
    lines.push('');
  }

  // -- Appendix: Evidence Items --------------------------
  if (evidenceItems.length > 0) {
    lines.push('## 附录：证据全文', '');
    for (const ev of evidenceItems) {
      const idx = evidenceIndex.get(ev.id) ?? '?';
      lines.push(`### [E${idx}] ${evidenceTypeLabel(ev.evidenceType)}`, '');
      lines.push(`> ...${md(ev.quoteMasked)}...`, '');
      lines.push(`- 来源情报：\`${ev.sourceIntelId}\``);
      lines.push(`- 创建时间：${new Date(ev.createdAt).toLocaleString('zh-CN')}`);
      lines.push('');
    }
  }

  return lines.join('\n');
}
