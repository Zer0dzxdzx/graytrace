import type { Report, ReportSection, RiskFinding } from '../../../contracts/generated/types';
import type { AnalysisRunResult } from '../api/analyze';
import { LEVEL_RANK, rankFindings } from './rank';

/* ---------- 后端写死的几句话 ---------- */

/** 规则写的段落，后端都在末尾注明，见 backend/agents/report_generate.py 里的 RULE_NOTE */
export const RULE_NOTE = '（本段由规则写成，不是大模型写的）';
/** 以前保存的案件里，规则写的报告只有这一句，没有注明 */
const TEMPLATE_BODY = /^共发现 \d+ 个实体、\d+ 个风险点。$/;
/** 材料多时，总述后面给每条材料补一章，见 backend/graph.py。后面这句也是以前的写法 */
const DETAIL_HEADING = /^情报 (\S+) 明细$/;
const DETAIL_BODY = /^该情报源涉及 \d+ 个实体/;
const SUMMARY_HEADING = '风险摘要';

/** 这一段是规则写的，不是大模型写的。 */
export const isByRules = (body: string) => body.endsWith(RULE_NOTE) || TEMPLATE_BODY.test(body);

/** 去掉末尾那句注明。只在别处已经说明是规则写的时候用 */
export const withoutRuleNote = (body: string) =>
  body.endsWith(RULE_NOTE) ? body.slice(0, -RULE_NOTE.length) : body;

/** 本该由大模型写、实际由规则写的有几章。逐条明细本来就是规则写的，不算。 */
export function templateChapters(report: Pick<Report, 'sections'>): {
  count: number;
  all: boolean;
} {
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

/* ---------- 章节 ---------- */

/** 某条材料的编号，从 1 开始；找不到返回 0。 */
export function sourceNumber(
  result: Pick<AnalysisRunResult, 'cleanIntels'>,
  sourceIntelId: string,
): number {
  return (
    result.cleanIntels.findIndex(
      (item) => item.id === sourceIntelId || item.rawIntelId === sourceIntelId,
    ) + 1
  );
}

function sectionIdOf(index: number): string {
  return `section-${String(index + 1).padStart(3, '0')}`;
}

export interface ReportChapter {
  /** section-003。地址里的锚点和质检问题都用它，不随排列顺序变 */
  id: string;
  section: ReportSection;
  /** 整章只写一条材料时的编号 */
  number?: number;
  /** 这一章写的是哪条风险结论 */
  finding?: RiskFinding;
}

/**
 * 后端给每条材料写一章，标题却都叫「风险摘要」。按引用的证据找到每章写的是哪条材料、哪条结论，
 * 再把这些章从最要紧的排起。没有证据可引用的那章，按它排在第几个算。写好几条材料的章位置不动。
 * 整份都是规则写的，报告末尾会说明，各章末尾就不再重复。
 */
export function reportChapters(
  data: Pick<AnalysisRunResult, 'cleanIntels' | 'evidenceItems' | 'riskFindings'>,
  written: ReportSection[],
): ReportChapter[] {
  const sections = templateChapters({ sections: written }).all
    ? written.map((section) => ({ ...section, body: withoutRuleNote(section.body) }))
    : written;
  const numberOf = new Map(
    data.evidenceItems.map((item) => [item.id, sourceNumber(data, item.sourceIntelId)]),
  );
  const findings = rankFindings(data.riskFindings);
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
      const numbers = new Set(
        cited.map((evidenceId) => numberOf.get(evidenceId) ?? 0).filter(Boolean),
      );
      if (numbers.size === 1) [number] = numbers;
      else if (numbers.size === 0 && onePerMessage) number = index + 1;
    }

    let finding: RiskFinding | undefined;
    let most = 0;
    for (const candidate of number ? findings : []) {
      const shared = candidate.evidenceIds.filter((evidenceId) =>
        cited.includes(evidenceId),
      ).length;
      if (shared > most) [finding, most] = [candidate, shared];
    }

    return number ? { id, section, number, finding } : { id, section };
  });

  const weight = ({ finding }: ReportChapter) =>
    finding ? (LEVEL_RANK[finding.riskLevel] ?? 0) : -1;
  const ranked = chapters
    .filter((chapter) => chapter.number)
    .sort(
      (a, b) =>
        weight(b) - weight(a) ||
        (b.finding?.confidence ?? 0) - (a.finding?.confidence ?? 0) ||
        a.number! - b.number!,
    );
  return chapters.map((chapter) => (chapter.number ? ranked.shift()! : chapter));
}
