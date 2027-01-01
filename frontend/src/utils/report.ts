import type { EvidenceItem, Report, ReportSection, RiskFinding } from '../../../contracts/generated/types';
import type { AnalysisRunResult } from '../api/analyze';
import { LEVEL_RANK, percent, rankFindings, sourceList } from '../components/RelationGraph/model';
import { sourceNumber } from '../components/SourceStrip/quotes';
import { riskTypeLabel, RISK_LEVEL_META } from '../constants/colors';

/* ---------- 后端写死的几句话 ---------- */

/** 规则写的段落，后端都在末尾注明，见 backend/agents/report_generate.py 里的 RULE_NOTE */
export const RULE_NOTE = '（本段由规则写成，不是大模型写的）';
/** 以前保存的案件里，规则写的报告只有这一句，没有注明 */
const TEMPLATE_BODY = /^共发现 \d+ 个实体、\d+ 个风险点。$/;
/** 材料多时，总述后面给每条材料补一章，见 backend/graph.py。后面这句也是以前的写法 */
const DETAIL_HEADING = /^情报 (\S+) 明细$/;
const DETAIL_BODY = /^该情报源涉及 \d+ 个实体/;
const SUMMARY_HEADING = '风险摘要';

const isByRules = (body: string) => body.endsWith(RULE_NOTE) || TEMPLATE_BODY.test(body);

/** 去掉末尾那句注明。只在别处已经说明是规则写的时候用 */
export const withoutRuleNote = (body: string) => (body.endsWith(RULE_NOTE) ? body.slice(0, -RULE_NOTE.length) : body);

/** 本该由大模型写、实际由规则写的有几章。逐条明细本来就是规则写的，不算。 */
export function templateChapters(report: Pick<Report, 'sections'>): { count: number; all: boolean } {
  const written = report.sections.filter((section) => !DETAIL_HEADING.test(section.heading));
  const count = written.filter((section) => isByRules(section.body)).length;
  return { count, all: count > 0 && count === written.length };
}

export function templateNote(report: Pick<Report, 'sections'>): string | null {
  const { count, all } = templateChapters(report);
  if (all) return '这份报告由规则写成，没有用大模型。';
  return count > 0 ? `有 ${count} 章由规则写成，其余由大模型写。` : null;
}

/** 只报了几个数，没有说出发现了什么。 */
export function isCountOnly(body: string): boolean {
  return TEMPLATE_BODY.test(body) || DETAIL_BODY.test(body);
}

/* ---------- 证据数量 ---------- */

/** 从多到少，后一个都是前一个里的一部分。 */
export interface EvidenceCounts {
  kept: number;
  cited: number;
  inChapters: number;
}

export function countEvidence(report: Pick<Report, 'sections' | 'evidenceIds'>, evidenceItems: EvidenceItem[]): EvidenceCounts {
  const kept = new Set(evidenceItems.map((item) => item.id));
  const count = (ids: string[]) => new Set(ids.filter((id) => kept.has(id))).size;
  const inChapters = report.sections.flatMap((section) => section.evidenceIds ?? []);
  return { kept: kept.size, cited: count([...(report.evidenceIds ?? []), ...inChapters]), inChapters: count(inChapters) };
}

/** 页面、Markdown 和 PDF 都用这几个名称。 */
export const EVIDENCE_COUNT_LABELS: Record<keyof EvidenceCounts, string> = {
  kept: '留下的证据',
  cited: '报告引用的证据',
  inChapters: '写进各章的证据',
};

/* ---------- 章节 ---------- */

function sectionIdOf(index: number): string {
  return `section-${String(index + 1).padStart(3, '0')}`;
}

export function formatReportSectionHeading(section: ReportSection, index: number): string {
  if (/^章节\s*\d{1,3}\s*·\s*/.test(section.heading)) {
    return section.heading;
  }
  const ordinal = String(index + 1).padStart(2, '0');
  return `章节 ${ordinal} · ${section.heading}`;
}

export interface ReportChapter {
  /** section-003。地址里的锚点和质检问题都用它，不随排列顺序变 */
  id: string;
  section: ReportSection;
  /** 「材料 3」或「章节 01」 */
  label: string;
  /** 「诈骗引流」，或报告自己写的标题 */
  title: string;
  heading: string;
  /** 整章只写一条材料时的编号 */
  number?: number;
  /** 这一章写的是哪条风险结论 */
  finding?: RiskFinding;
}

/**
 * 后端给每条材料写一章，标题却都叫「风险摘要」。按引用的证据找到对应的材料和结论，换成分得清的标题，
 * 再把这些章从最要紧的排起。没有证据可引用的那章，按它排在第几个算。报告自己起的标题和它们的位置都不动。
 * 整份都是规则写的，报告开头会说明，各章末尾就不再重复。
 */
export function reportChapters(data: Pick<AnalysisRunResult, 'cleanIntels' | 'evidenceItems' | 'riskFindings'>, written: ReportSection[]): ReportChapter[] {
  const sections = templateChapters({ sections: written }).all
    ? written.map((section) => ({ ...section, body: withoutRuleNote(section.body) }))
    : written;
  const numberOf = new Map(data.evidenceItems.map((item) => [item.id, sourceNumber(data, item.sourceIntelId)]));
  const findings = rankFindings(data.riskFindings);
  const judged = new Set(findings.flatMap((finding) => finding.evidenceIds.map((evidenceId) => numberOf.get(evidenceId))));
  // 有逐条明细时，「风险摘要」是整批材料的总述
  const hasDetails = sections.some((section) => DETAIL_HEADING.test(section.heading));
  const onePerMessage = sections.length === data.cleanIntels.length;

  const chapters = sections.map((section, index): ReportChapter => {
    const id = sectionIdOf(index);
    const cited = section.evidenceIds ?? [];
    const intelId = section.heading.match(DETAIL_HEADING)?.[1];
    let number = 0;
    if (intelId) number = sourceNumber(data, intelId);
    else if (section.heading === SUMMARY_HEADING && !hasDetails) {
      const numbers = new Set(cited.map((evidenceId) => numberOf.get(evidenceId) ?? 0).filter(Boolean));
      if (numbers.size === 1) [number] = numbers;
      else if (numbers.size === 0 && onePerMessage) number = index + 1;
    }

    let finding: RiskFinding | undefined;
    let most = 0;
    for (const candidate of number ? findings : []) {
      const shared = candidate.evidenceIds.filter((evidenceId) => cited.includes(evidenceId)).length;
      if (shared > most) [finding, most] = [candidate, shared];
    }

    if (number) {
      const label = `材料 ${number}`;
      let title = judged.has(number) ? section.heading : '没有判出风险';
      if (finding) title = riskTypeLabel(finding.riskType);
      return { id, section, label, title, heading: `${label} · ${title}`, number, finding };
    }
    const heading = formatReportSectionHeading(section, index);
    const [, label, title] = heading.match(/^(章节\s*\d+)\s*·\s*([^]*)$/)!;
    return { id, section, label, title, heading };
  });

  const weight = ({ finding }: ReportChapter) => (finding ? LEVEL_RANK[finding.riskLevel] ?? 0 : -1);
  const ranked = chapters
    .filter((chapter) => chapter.number)
    .sort((a, b) => weight(b) - weight(a) || (b.finding?.confidence ?? 0) - (a.finding?.confidence ?? 0) || a.number! - b.number!);
  return chapters.map((chapter) => (chapter.number ? ranked.shift()! : chapter));
}

/** 「材料 3」，这条结论出自哪几条材料。 */
export function findingSources(data: Pick<AnalysisRunResult, 'cleanIntels' | 'evidenceItems'>, finding: RiskFinding): string {
  const cited = new Set(finding.evidenceIds);
  const numbers = data.evidenceItems.filter((item) => cited.has(item.id)).map((item) => sourceNumber(data, item.sourceIntelId)).filter(Boolean);
  return sourceList([...new Set(numbers)].sort((a, b) => a - b));
}

/** 「1 条高危：诈骗引流，材料 3，95%。另外 5 条中危。」rejected 是复核时驳回、已经从 data 里去掉的条数。 */
export function riskSentence(data: Pick<AnalysisRunResult, 'cleanIntels' | 'evidenceItems' | 'riskFindings'>, rejected = 0): string {
  const levels = (['high', 'medium', 'low'] as const)
    .map((level) => ({ label: RISK_LEVEL_META[level].label, findings: rankFindings(data.riskFindings).filter((finding) => finding.riskLevel === level) }))
    .filter(({ findings }) => findings.length > 0);
  const [top, ...rest] = levels;
  if (!top) return rejected > 0 ? `${rejected} 条风险结论都已驳回。` : '这批材料没有得出风险结论。';

  const [first] = top.findings;
  const others = rest.map(({ label, findings }) => `${findings.length} 条${label}`).join('、');
  return [
    `${top.findings.length} 条${top.label}`,
    top.findings.length > 1 ? '，置信度最高的是' : '：',
    `${riskTypeLabel(first.riskType)}，${findingSources(data, first)}，${percent(first.confidence)}。`,
    others && `另外 ${others}。`,
    rejected > 0 && `已驳回的 ${rejected} 条不算在内。`,
  ].filter(Boolean).join('');
}
