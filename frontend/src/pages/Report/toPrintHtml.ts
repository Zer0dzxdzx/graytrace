// TODO: shared structure logic with toMarkdown.ts — extract common data assembly, keep format-specific rendering
import type {
  Report,
  Entity,
  IntelCluster,
  EvidenceItem,
  RiskFinding,
} from '../../../../contracts/generated/types';
import type { ReviewDecisionForMarkdown } from './toMarkdown';
import { ENTITY_TYPE_LABELS } from '../../components/RelationGraph/graphConfig';
import { ENTITY_TYPE_META, RISK_TYPE_META, RISK_LEVEL_META, QUALITY_ISSUE_META } from '../../constants/colors';
import { buildDisposalPlan, priorityLabel } from './disposalPlan';
import { buildEvidenceMetrics, formatReportSectionHeading } from './reportDisplay';

export interface ToPrintHtmlInput {
  report: Report;
  entities: Entity[];
  clusters?: IntelCluster[] | null;
  evidenceItems: EvidenceItem[];
  riskFindings: RiskFinding[];
  reviewDecisions?: ReviewDecisionForMarkdown[];
}

function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const CSS = `
* { margin: 0; padding: 0; box-sizing: border-box; }
body {
  font-family: "PingFang SC", "Microsoft YaHei", "Helvetica Neue", sans-serif;
  font-size: 13pt;
  color: #1a1a1a;
  line-height: 1.8;
  max-width: 720px;
  margin: 0 auto;
  padding: 40px 20px;
}
h1 { font-size: 24pt; margin: 0 0 8px; color: #111; text-align: center; }
h2 { font-size: 16pt; margin: 32px 0 12px; padding-bottom: 6px; border-bottom: 2px solid #e11d48; color: #be123c; }
h3 { font-size: 13pt; margin: 20px 0 8px; color: #333; }
table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 11pt; }
th, td { padding: 8px 12px; border: 1px solid #ddd; text-align: left; }
th { background: #f5f5f5; font-weight: 700; }
code { background: #f5f5f5; padding: 1px 5px; border-radius: 3px; font-size: 10pt; }
blockquote { margin: 8px 0; padding: 8px 16px; border-left: 3px solid #e11d48; background: #fef2f2; color: #555; font-style: italic; }
ul, ol { padding-left: 24px; margin: 8px 0; }
li { margin: 4px 0; }
.meta-table { margin-bottom: 24px; }
.meta-table td:first-child { font-weight: 700; width: 120px; color: #666; }
.evidence-ref { color: #be123c; font-weight: 700; }
.section-body { margin: 8px 0 16px; white-space: pre-wrap; }
.quality-issue { margin: 8px 0; padding: 10px 16px; border-left: 3px solid #f59e0b; background: #fffbeb; }
.quality-issue--critical { border-left-color: #dc2626; background: #fef2f2; }
.footer { margin-top: 40px; padding-top: 16px; border-top: 1px solid #e5e5e5; color: #999; font-size: 10pt; text-align: center; }
@media print {
  body { padding: 0; }
  @page { margin: 20mm; }
}
`;

export function toPrintHtml(input: ToPrintHtmlInput): string {
  const { report, entities, clusters, evidenceItems, riskFindings } = input;

  const evidenceIndex = new Map<string, number>();
  evidenceItems.forEach((ev, i) => evidenceIndex.set(ev.id, i + 1));
  const evidenceMetrics = buildEvidenceMetrics(report, evidenceItems);

  const parts: string[] = [];
  parts.push('<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">');
  parts.push(`<title>${esc(report.title)}</title>`);
  parts.push(`<style>${CSS}</style></head><body>`);

  // Title
  parts.push(`<h1>${esc(report.title)}</h1>`);

  // Meta table
  parts.push('<table class="meta-table">');
  parts.push(`<tr><td>Report ID</td><td><code>${esc(report.id)}</code></td></tr>`);
  parts.push(
    `<tr><td>创建时间</td><td>${report.createdAt ? new Date(report.createdAt).toLocaleString('zh-CN') : '-'}</td></tr>`,
  );
  parts.push(`<tr><td>章节数</td><td>${report.sections.length}</td></tr>`);
  parts.push(`<tr><td>唯一证据数</td><td>${evidenceMetrics.uniqueEvidenceCount}</td></tr>`);
  parts.push(`<tr><td>证据引用次数</td><td>${evidenceMetrics.evidenceReferenceCount}</td></tr>`);
  parts.push(`<tr><td>实体数</td><td>${entities.length}</td></tr>`);
  parts.push(`<tr><td>风险研判数</td><td>${riskFindings.length}</td></tr>`);
  if (clusters && clusters.length > 0) {
    parts.push(`<tr><td>聚类数</td><td>${clusters.length}</td></tr>`);
  }
  parts.push('</table>');

  // Risk Summary
  if (riskFindings.length > 0) {
    parts.push('<h2>风险摘要</h2><ul>');
    for (const rf of riskFindings) {
      const rtMeta = RISK_TYPE_META[rf.riskType];
      const rlMeta = RISK_LEVEL_META[rf.riskLevel];
      const riskLabel = rtMeta?.label ?? rf.riskType;
      const levelLabel = rlMeta?.label ?? rf.riskLevel;
      const refs = rf.evidenceIds
        .filter((id) => evidenceIndex.has(id))
        .map((id) => `<span class="evidence-ref">[E${evidenceIndex.get(id)}]</span>`)
        .join(' ');
      parts.push(
        `<li><strong>${esc(riskLabel)}</strong> (${esc(levelLabel)}) 置信度 ${Math.round(rf.confidence * 100)}% ${refs}</li>`,
      );
    }
    parts.push('</ul>');
  }

  // Disposal Plan
  const disposalPlan = buildDisposalPlan({ entities, evidenceItems, riskFindings });
  if (disposalPlan.length > 0) {
    parts.push('<h2>对抗方案清单</h2>');
    parts.push('<table><tr><th>优先级</th><th>处置动作</th><th>对象</th><th>原因</th><th>证据</th></tr>');
    for (const item of disposalPlan) {
      const refs = item.evidenceIds
        .filter((id) => evidenceIndex.has(id))
        .map((id) => `<span class="evidence-ref">[E${evidenceIndex.get(id)}]</span>`)
        .join(' ');
      parts.push(
        `<tr><td>${esc(priorityLabel(item.priority))}</td><td>${esc(item.action)}</td><td>${esc(item.targetLabel)}</td><td>${esc(item.reason)}</td><td>${refs || '-'}</td></tr>`,
      );
    }
    parts.push('</table>');
  }

  // Sections
  if (report.sections.length > 0) {
    parts.push('<h2>报告章节</h2>');
    for (const [idx, section] of report.sections.entries()) {
      parts.push(`<h3>${esc(formatReportSectionHeading(section, idx))}</h3>`);
      parts.push(`<div class="section-body">${esc(section.body)}</div>`);
      const evIds = section.evidenceIds ?? [];
      if (evIds.length > 0) {
        const refs = evIds
          .filter((id) => evidenceIndex.has(id))
          .map((id) => `<span class="evidence-ref">[E${evidenceIndex.get(id)}]</span>`)
          .join(' ');
        parts.push(`<p><em>证据引用：${refs}</em></p>`);
      }
    }
  }

  // Entity List
  if (entities.length > 0) {
    parts.push('<h2>实体清单</h2>');
    parts.push('<table><tr><th>实体 ID</th><th>类型</th><th>脱敏值</th><th>置信度</th></tr>');
    for (const e of entities) {
      const typeLabel = ENTITY_TYPE_LABELS[e.type] ?? ENTITY_TYPE_META[e.type]?.label ?? e.type;
      parts.push(
        `<tr><td><code>${esc(e.id)}</code></td><td>${esc(typeLabel)}</td><td>${esc(e.valueMasked)}</td><td>${Math.round(e.confidence * 100)}%</td></tr>`,
      );
    }
    parts.push('</table>');
  }

  // Clusters
  if (clusters && clusters.length > 0) {
    parts.push('<h2>聚类摘要</h2><ul>');
    for (const c of clusters) {
      parts.push(
        `<li><strong>${esc(c.clusterType)}</strong> (${c.memberIds.length} 条) — ${esc(c.summary)} (置信度 ${Math.round(c.confidence * 100)}%)</li>`,
      );
    }
    parts.push('</ul>');
  }

  // Quality Issues
  if (report.qualityIssues && report.qualityIssues.length > 0) {
    parts.push('<h2>质检问题</h2>');
    for (const qi of report.qualityIssues) {
      const meta = QUALITY_ISSUE_META[qi.type];
      const label = meta?.label ?? qi.type;
      const cls = qi.severity === 'critical' ? 'quality-issue quality-issue--critical' : 'quality-issue';
      parts.push(
        `<div class="${cls}"><strong>[${esc(label)}]</strong> (${esc(qi.severity)}) ${esc(qi.message)}</div>`,
      );
    }
  }

  // Analyst Review Decisions
  if (input.reviewDecisions && input.reviewDecisions.length > 0) {
    parts.push('<h2>人工复核记录</h2>');
    parts.push('<table><tr><th>对象</th><th>ID</th><th>决策</th><th>备注</th></tr>');
    for (const decision of input.reviewDecisions) {
      parts.push(
        `<tr><td>${esc(decision.targetType)}</td><td><code>${esc(decision.targetId)}</code></td><td>${esc(decision.decision)}</td><td>${esc(decision.note ?? '')}</td></tr>`,
      );
    }
    parts.push('</table>');
  }

  // Evidence Appendix
  if (evidenceItems.length > 0) {
    parts.push('<h2>附录：证据全文</h2>');
    for (const ev of evidenceItems) {
      const idx = evidenceIndex.get(ev.id) ?? '?';
      parts.push(`<h3>[E${idx}] ${esc(ev.evidenceType)}</h3>`);
      parts.push(`<blockquote>...${esc(ev.quoteMasked)}...</blockquote>`);
      parts.push(`<p>来源情报：<code>${esc(ev.sourceIntelId)}</code> | 证据类型：${esc(ev.evidenceType)} | 创建时间：${new Date(ev.createdAt).toLocaleString('zh-CN')}</p>`);
    }
  }

  // Footer
  parts.push(
    `<div class="footer">GrayTrace 报告 · ${new Date().toLocaleString('zh-CN')}</div>`,
  );

  parts.push('</body></html>');
  return parts.join('\n');
}
