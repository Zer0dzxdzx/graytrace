import { shortTime } from '../../../case/time';
import { RISK_LEVEL_META } from '../../../constants/colors';
import { entityTypeLabel } from '../../../constants/entities';
import { needsOriginal, numbersOf, toCheck, type PlanRow } from '../shared/disposalPlan';
import { OLDER_NOTE, type CaseRecords } from '../shared/records';
import type { CaseReport, ReportItem } from './caseReport';
import { qualityWords, type ReportIssue } from './quality';

/**
 * 原文里的符号会被当成排版：打码的 **** 整个消失，# 开头的一行变成标题，网址变成能点的链接。
 * 所以先转义，再压成一行。
 */
function md(text: string): string {
  return text
    .trim()
    .replace(/[\\`*_[\]<>#|~&]/g, '\\$&')
    .replace(/\s*\n\s*/g, ' ')
    .replace(/:\/\//g, '\\://')
    .replace(/\bwww(?=\.)/gi, '$&\\')
    .replace(/^([-+=])/, '\\$1')
    .replace(/^(\d+)([.)])/, '$1\\$2');
}

const list = (lines: string[]) => lines.map((line) => `- ${md(line)}`).join('\n');
const table = (head: string[], rows: string[][]) =>
  [
    `| ${head.join(' | ')} |`,
    `|${' --- |'.repeat(head.length)}`,
    ...rows.map((row) => `| ${row.map(md).join(' | ')} |`),
  ].join('\n');

/** 一节。没有内容就连标题也不写。 */
const section = (title: string, parts: string[]) =>
  parts.length > 0 ? [`## ${title}`, ...parts] : [];

const issueLine = ({ name, isHint, text }: ReportIssue) =>
  `${name}：${isHint ? '（提示）' : ''}${text}`;

function itemParts({ n, kind, level, texts, quote, facts, confidence }: ReportItem): string[] {
  const proof = facts.map(({ name, lines }) => `${name}：${lines.join('；')}`);
  return [
    `### 材料 ${n}，${md(kind)}${level ? `，${RISK_LEVEL_META[level].label}` : ''}`,
    ...texts.map(md),
    `> ${md(quote)}`,
    list(confidence ? [...proof, `系统给的可信度：${confidence}`] : proof),
  ];
}

function planParts(plan: PlanRow[]): string[] {
  const rows = toCheck(plan).map(({ entity, action, reason, messages }) => [
    entity.name,
    entityTypeLabel(entity.type),
    action,
    reason,
    numbersOf(messages),
  ]);
  return rows.length > 0 ? [table(['对象', '类型', '做什么', '为什么', '出自'], rows)] : [];
}

function originalParts(plan: PlanRow[]): string[] {
  const lines = needsOriginal(plan).map(
    ({ message, entity, why }) => `材料 ${message.n}，${entity.name}：${why}`,
  );
  return lines.length > 0 ? [list(lines)] : [];
}

function recordParts({ lines, older }: CaseRecords): string[] {
  return [
    ...(lines.length > 0
      ? [list(lines.map(({ at, text, more }) => [shortTime(at), text, ...more].join('，')))]
      : []),
    ...(older.length > 0 ? [OLDER_NOTE, list(older)] : []),
  ];
}

function qualityParts(issues: ReportIssue[], issuesOutside: number): string[] {
  const { result, outside } = qualityWords(
    issues.filter(({ isHint }) => !isHint),
    issuesOutside,
  );
  return [
    `${result}。${outside ?? ''}`,
    ...(issues.length > 0 ? [list(issues.map(issueLine))] : []),
  ];
}

/** 一份能直接发出去的 Markdown，内容和页面、PDF 一样。 */
export function toMarkdown({
  title,
  isDraft,
  summary,
  tally,
  notes,
  overviews,
  items,
  plan,
  issues,
  issuesOutside,
  records,
  source,
  madeBy,
  stamp,
  warnings,
}: CaseReport): string {
  const made = [
    ...madeBy,
    ...(stamp ? [`报告编号 ${stamp.id}${stamp.at ? `，生成于 ${stamp.at}` : ''}。`] : []),
  ];
  return `${[
    `# ${md(title)}${isDraft ? '（草稿）' : ''}`,
    md(summary),
    `${tally.map(({ name, n }) => `${name} ${n} 条`).join('，')}。`,
    ...[...notes, ...warnings].map(md),
    ...section(
      '总述',
      overviews.flatMap(({ texts }) => texts.map(md)),
    ),
    ...section('确认的风险', items.flatMap(itemParts)),
    ...section('要交出去的', planParts(plan)),
    ...section('要看原文的', originalParts(plan)),
    ...section('质检', source ? qualityParts(issues, issuesOutside) : []),
    ...section('处理记录', recordParts(records)),
    ...section('怎么来的', made.length > 0 ? [list(made)] : []),
  ].join('\n\n')}\n`;
}
