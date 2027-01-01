// TODO: shared structure logic with toMarkdown.ts — extract common data assembly, keep format-specific rendering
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
import { keepAmounts } from '../../utils/amounts';
import { countEvidence, EVIDENCE_COUNT_LABELS, reportChapters, templateNote } from '../../utils/report';
import overpassUrl from '../../assets/fonts/overpass-latin.woff2?url';

export interface ToPrintHtmlInput {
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

function esc(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// 打印机默认不印底色，所以层次靠线和字重；少数带底色的标牌单独声明要印出来
const CSS = `
@font-face { font-family: Overpass; src: url("${overpassUrl}") format("woff2"); font-weight: 400 900; }
* { margin: 0; padding: 0; box-sizing: border-box; }
body {
  max-width: 720px;
  margin: 0 auto;
  padding: 40px 20px;
  color: #10151c;
  font: 400 11pt/1.7 Overpass, "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
h1 { margin-bottom: 14px; font-size: 25pt; font-weight: 900; line-height: 1.25; }
h2 { margin: 30px 0 10px; font-size: 16pt; font-weight: 900; line-height: 1.35; }
h3 { margin: 18px 0 4px; font-size: 12pt; font-weight: 800; }
h1, h2, h3 { break-after: avoid; }
strong { font-weight: 800; }
em { font-style: normal; }
ul { list-style: none; }
table { width: 100%; margin: 8px 0; border-collapse: collapse; font-size: 10pt; line-height: 1.5; }
th { padding: 5px 10px 5px 0; border-bottom: 3px solid #10151c; font-weight: 700; text-align: left; white-space: nowrap; }
td { padding: 7px 10px 7px 0; border-bottom: 1px solid #d5dbe2; vertical-align: top; }
tr, li, blockquote, .quality-issue { break-inside: avoid; }
code { font: 9pt ui-monospace, "Cascadia Mono", Consolas, monospace; color: #55616e; }
blockquote { font-size: 11pt; break-after: avoid; }
td:first-child { white-space: nowrap; }
.meta-table td { padding-block: 4px; }
.meta-table td:first-child { width: 120px; color: #55616e; }
.meta-table td:last-child { font-weight: 700; }
.findings li { padding: 5px 0; border-bottom: 1px solid #d5dbe2; }
.evidence-ref { color: #0057d0; font-weight: 800; white-space: nowrap; }
.high { padding: 1px 7px; background: #d9201a; color: #fff; font-weight: 800; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.section-body { white-space: pre-wrap; }
.source { margin-bottom: 14px; break-before: avoid; color: #55616e; font-size: 9pt; }
.quality-issue { display: grid; grid-template-columns: 64px 1fr; gap: 12px; align-items: start; padding: 6px 0; }
.quality-issue svg { margin-top: 1px; }
.footer { margin-top: 36px; color: #55616e; font-size: 9pt; }
@media print {
  body { max-width: none; padding: 0; }
  @page { margin: 18mm; }
}
`;

// 和页面上的 QcMark 一样：接不上原文的，画成灰色虚线和一个叉
const FAILED_MARK = '<svg width="64" height="22" viewBox="0 0 64 22" fill="none" aria-hidden="true">'
  + '<path d="M0 11h41" stroke="#8a96a3" stroke-width="8" stroke-dasharray="9 5"/>'
  + '<path d="m47 4 14 14m0-14L47 18" stroke="#10151c" stroke-width="4.5"/></svg>';

export function toPrintHtml(input: ToPrintHtmlInput): string {
  const { report, cleanIntels = [], entities, clusters, evidenceItems, riskFindings } = input;

  const evidenceIndex = new Map<string, number>();
  evidenceItems.forEach((ev, i) => evidenceIndex.set(ev.id, i + 1));
  const counts = countEvidence(report, evidenceItems);
  const { kept, rejectedRisks, verdictOf, records } = applyDecisions(
    { cleanIntels, entities, relations: input.relations ?? [], evidenceItems, riskFindings },
    input.reviewDecisions ?? [],
  );

  const parts: string[] = [];
  parts.push('<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">');
  parts.push(`<title>${esc(report.title)}</title>`);
  parts.push(`<style>${CSS}</style></head><body>`);

  // Title
  parts.push(`<h1>${esc(report.title)}</h1>`);

  // Meta table
  parts.push('<table class="meta-table">');
  parts.push(`<tr><td>报告编号</td><td><code>${esc(report.id)}</code></td></tr>`);
  parts.push(
    `<tr><td>创建时间</td><td>${report.createdAt ? new Date(report.createdAt).toLocaleString('zh-CN') : '-'}</td></tr>`,
  );
  parts.push(`<tr><td>章节数</td><td>${report.sections.length}</td></tr>`);
  for (const key of ['kept', 'cited', 'inChapters'] as const) parts.push(`<tr><td>${EVIDENCE_COUNT_LABELS[key]}</td><td>${counts[key]}</td></tr>`);
  parts.push(`<tr><td>实体数</td><td>${entities.length}</td></tr>`);
  parts.push(`<tr><td>风险研判数</td><td>${riskFindings.length}${rejectedRisks > 0 ? `，其中 ${rejectedRisks} 条已驳回` : ''}</td></tr>`);
  if (clusters && clusters.length > 0) {
    parts.push(`<tr><td>聚类数</td><td>${clusters.length}</td></tr>`);
  }
  parts.push('</table>');
  const templated = templateNote(report);
  if (templated) parts.push(`<p>${esc(templated)}</p>`);

  // Risk Summary
  if (riskFindings.length > 0) {
    parts.push('<h2>风险摘要</h2><ul class="findings">');
    for (const rf of riskFindings) {
      const rtMeta = RISK_TYPE_META[rf.riskType];
      const rlMeta = RISK_LEVEL_META[rf.riskLevel];
      const riskLabel = rtMeta?.label ?? rf.riskType;
      const levelLabel = rlMeta?.label ?? rf.riskLevel;
      const refs = rf.evidenceIds
        .filter((id) => evidenceIndex.has(id))
        .map((id) => `<span class="evidence-ref">[E${evidenceIndex.get(id)}]</span>`)
        .join(' ');
      const verdict = verdictOf('risk', rf.id);
      parts.push(
        `<li><strong>${esc(riskLabel)}</strong> ${rf.riskLevel === 'high' ? `<span class="high">${esc(levelLabel)}</span>` : `(${esc(levelLabel)})`} 置信度 ${Math.round(rf.confidence * 100)}%${verdict ? `，<strong>${esc(verdict)}</strong>` : ''} ${refs}</li>`,
      );
    }
    parts.push('</ul>');
  }

  // Disposal Plan
  const disposalPlan = buildDisposalPlan(kept);
  if (disposalPlan.length > 0) {
    parts.push('<h2>对抗方案清单</h2>');
    parts.push('<table><thead><tr><th>优先级</th><th>处置动作</th><th>对象</th><th>原因</th><th>证据</th></tr></thead>');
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
    if (rejectedRisks > 0) parts.push(`<p>${BEFORE_REVIEW_NOTE}</p>`);
    for (const { section, heading, finding } of reportChapters({ cleanIntels, evidenceItems, riskFindings }, report.sections)) {
      const verdict = finding && verdictOf('risk', finding.id);
      parts.push(`<h3>${esc(heading)}${finding ? `（${esc(findingGrade(finding))}${verdict ? `，${esc(verdict)}` : ''}）` : ''}</h3>`);
      parts.push(`<div class="section-body">${esc(keepAmounts(section.body))}</div>`);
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
    parts.push('<table><thead><tr><th>实体 ID</th><th>类型</th><th>脱敏值</th><th>置信度</th></tr></thead>');
    for (const e of entities) {
      const typeLabel = ENTITY_TYPE_LABELS[e.type] ?? e.type;
      const verdict = verdictOf('entity', e.id);
      parts.push(
        `<tr><td><code>${esc(e.id)}</code></td><td>${esc(typeLabel)}</td><td>${esc(e.valueMasked)}${verdict ? `（${esc(verdict)}）` : ''}</td><td>${Math.round(e.confidence * 100)}%</td></tr>`,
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
      parts.push(
        `<div class="quality-issue">${qi.severity === 'info' ? '<span></span>' : FAILED_MARK}<p><strong>[${esc(label)}]</strong> (${esc(qi.severity)}) ${esc(qi.message)}</p></div>`,
      );
    }
  }

  // Analyst Review Decisions
  if (records.length > 0) {
    parts.push('<h2>人工复核记录</h2>');
    parts.push('<table><thead><tr><th>类型</th><th>对象</th><th>结果</th><th>备注</th></tr></thead>');
    for (const record of records) parts.push(`<tr>${record.map((cell) => `<td>${esc(cell)}</td>`).join('')}</tr>`);
    parts.push('</table>');
  }

  // Evidence Appendix
  if (evidenceItems.length > 0) {
    parts.push('<h2>附录：证据全文</h2>');
    for (const ev of evidenceItems) {
      const idx = evidenceIndex.get(ev.id) ?? '?';
      parts.push(`<h3>[E${idx}] ${esc(evidenceTypeLabel(ev.evidenceType))}</h3>`);
      parts.push(`<blockquote>...${esc(ev.quoteMasked)}...</blockquote>`);
      parts.push(`<p class="source">来源情报：<code>${esc(ev.sourceIntelId)}</code> | 创建时间：${new Date(ev.createdAt).toLocaleString('zh-CN')}</p>`);
    }
  }

  // Footer
  parts.push(
    `<div class="footer">GrayTrace 报告 · ${new Date().toLocaleString('zh-CN')}</div>`,
  );

  parts.push('</body></html>');
  return parts.join('\n');
}
