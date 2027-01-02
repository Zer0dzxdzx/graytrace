import type { Report, RiskLevel } from '../../../../../contracts/generated/types';
import type { AnalysisCase } from '../../../api/cases';
import { shortTime } from '../../../case/time';
import type { CaseEntity, CaseMessage, CaseView } from '../../../case/types';
import { FAILED } from '../../../case/words';
import { riskTypeLabel, RISK_LEVEL_META } from '../../../constants/colors';
import { withoutRuleNote, type ReportChapter } from '../../../utils/report';
import { buildDisposalPlan, numbersOf, type PlanRow } from '../shared/disposalPlan';
import { caseRecords, type CaseRecords } from '../shared/records';
import { applyDecisions, type Reviewed } from '../shared/reviewed';
import { mapChapters, TOP, type ChapterMap } from './chapters';
import { factsOf, type Fact } from './facts';
import { placeIssues, type ReportIssue } from './quality';
import { timingOf, writtenBy, type Timing } from './timing';

/** 报告里的一条：一条确认过的材料 */
export interface ReportItem {
  n: number;
  /** section-003，地址里 # 后面的那段 */
  anchor: string;
  /** 人工补上的没有等级 */
  level?: RiskLevel;
  /** 「诈骗引流」「人工补上」 */
  kind: string;
  /** 说明，一项一段 */
  texts: string[];
  /** 打过码的原话 */
  quote: string;
  /** 「看证据」里的内容 */
  facts: Fact[];
  /** 系统给的可信度，页面上不写，只写进导出的文件 */
  confidence?: string;
  issues: ReportIssue[];
}

/** 整批的总述 */
export interface Overview {
  anchor: string;
  texts: string[];
  issues: ReportIssue[];
}

/** 一份报告要写的全部内容。页面、Markdown 和 PDF 只管排版，内容都从这里取。 */
export interface CaseReport {
  title: string;
  /** 还有没判的 */
  isDraft: boolean;
  summary: string;
  tally: Array<{ name: string; n: number }>;
  notes: string[];
  reviewed: Reviewed;
  chapters: ChapterMap;
  overviews: Overview[];
  items: ReportItem[];
  plan: PlanRow[];
  issues: ReportIssue[];
  /** 说整份报告的那几处 */
  topIssues: ReportIssue[];
  /** 没写进报告的章节里还有几处质检问题 */
  issuesOutside: number;
  records: CaseRecords;
  /** 说明是谁写的、分析用了多久，一项一句 */
  madeBy: string[];
  /** 报告的编号，和什么时候写成的。没写成报告就没有 */
  stamp: { id: string; at: string } | null;
  timing: Timing | null;
  /** 分析时写的报告。没写成就没有，这里只按人的判断列出 */
  source: Report | null;
  /** 报告可能缺了什么 */
  warnings: string[];
}

const LEVELS: RiskLevel[] = ['high', 'medium', 'low'];
const addedText = ({ isFailed }: CaseMessage) =>
  `系统${isFailed ? FAILED : '没发现风险'}，审核员看过后补上的。`;

function summaryOf({ counts }: CaseView, confirmed: CaseMessage[]): string {
  const { open, messages } = counts;
  if (open > 0 && confirmed.length === 0) return `还没有确认的风险，还有 ${open} 条没判。`;
  if (open > 0) return `已确认 ${confirmed.length} 条，还有 ${open} 条没确认，没写进报告。`;
  if (confirmed.length === 0) return `${messages} 条材料里没有确认的风险。`;
  const parts = [
    ...LEVELS.map((level) => ({
      n: confirmed.filter(({ top }) => top?.riskLevel === level).length,
      name: RISK_LEVEL_META[level].label,
    })),
    { n: counts.missed, name: '人工补上' },
  ];
  return `${messages} 条材料里有 ${confirmed.length} 条有风险：${parts
    .filter(({ n }) => n > 0)
    .map(({ n, name }) => `${n} 条${name}`)
    .join('、')}。`;
}

function tallyOf({ counts }: CaseView): CaseReport['tally'] {
  return [
    { name: '确认风险', n: counts.confirmed + counts.missed },
    { name: '误报', n: counts.falseAlarm },
    { name: '没确认', n: counts.open },
    { name: '没看过', n: counts.unread },
    ...(counts.failed > 0 ? [{ name: FAILED, n: counts.failed }] : []),
    ...(counts.clear > 0 ? [{ name: '看过，没问题', n: counts.clear }] : []),
  ];
}

function notesOf({ messages, counts: { missed, unread } }: CaseView): string[] {
  const failed = messages.filter(({ isFailed, verdict }) => isFailed && !verdict);
  return [
    missed > 0 ? `确认风险里有 ${missed} 条是人工补上的。` : '',
    failed.length > 0 ? `${numbersOf(failed)} ${FAILED}，没有结果，不等于安全。` : '',
    unread > 0 ? `没看过的 ${unread} 条，系统没发现风险，不等于安全。` : '',
  ].filter(Boolean);
}

/** 说明是分析时写的，里面还有后来人工去掉的对象；图上已经没有了，要说一句，不然对不上。 */
function removedFrom({ entities }: CaseView, isNamed: (entity: CaseEntity) => boolean): string[] {
  const removed = entities.filter((entity) => entity.isRemoved && isNamed(entity));
  // 同一个名字可能既是群、又是黑话，只写一次
  const names = [...new Set(removed.map(({ name }) => name))];
  return names.length > 0 ? [`人工去掉了 ${names.join('、')}。`] : [];
}

function madeBy(report: Report | null, timing: Timing | null): string[] {
  return [writtenBy(report) ?? '', timing?.total ?? ''].filter(Boolean);
}

/** 由案件写出报告：只写确认过的材料，别的只数个数。 */
export function caseReport(record: AnalysisCase, view: CaseView): CaseReport {
  const report = view.snapshot.report ?? null;
  const reviewed = applyDecisions(view, record.reviewDecisions);
  const chapters = mapChapters(view, reviewed.confirmed);
  const { issues, outside } = placeIssues(report?.qualityIssues ?? [], chapters.placeOf);
  const timing = timingOf(view.snapshot);
  const issuesAt = (anchor: string) => issues.filter((issue) => issue.anchor === anchor);

  const itemOf = (message: CaseMessage): ReportItem => {
    const { n, top, why, text } = message;
    const own = chapters.own(n);
    const anchor = chapters.anchorOf(n);
    return {
      n,
      anchor,
      level: top?.riskLevel,
      kind: top ? riskTypeLabel(top.riskType) : '人工补上',
      texts: [
        top ? why || '系统没有写说明。' : addedText(message),
        ...own.more.map(({ section }) => withoutRuleNote(section.body)),
        ...removedFrom(view, ({ messages }) => messages.includes(n)),
      ],
      quote: text,
      facts: factsOf(view, reviewed, message, own),
      confidence: top && `${Math.round(top.confidence * 100)}%`,
      issues: issuesAt(anchor),
    };
  };

  const overviewOf = ({ id, section }: ReportChapter): Overview => {
    const text = withoutRuleNote(section.body);
    const removed = removedFrom(view, ({ valueMasked }) => text.includes(valueMasked));
    return { anchor: id, texts: [text, ...removed], issues: issuesAt(id) };
  };

  return {
    title: record.title,
    isDraft: view.counts.open > 0,
    summary: summaryOf(view, reviewed.confirmed),
    tally: tallyOf(view),
    notes: notesOf(view),
    reviewed,
    chapters,
    overviews: chapters.overviews.map(overviewOf),
    items: reviewed.confirmed.map(itemOf),
    plan: buildDisposalPlan(view, reviewed),
    issues,
    topIssues: issuesAt(TOP.anchor),
    issuesOutside: outside,
    records: caseRecords(view, record.reviewDecisions, record.events ?? []),
    madeBy: madeBy(report, timing),
    stamp: report && { id: report.id, at: report.createdAt ? shortTime(report.createdAt) : '' },
    timing,
    source: report,
    warnings: [
      timing?.warning ?? '',
      report ? '' : '这次分析没有写出说明，下面只按人工判断列出。',
    ].filter(Boolean),
  };
}
