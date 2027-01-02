import type { ReportSection } from '../../../contracts/generated/types';
import type { CaseSnapshot } from '../api/cases';
import { isCountOnly, reportChapters, withoutRuleNote } from '../utils/report';

/** 报告里的句子搬到案件页以后多余的部分：类型和等级旁边已经写了，「别处有没有」下面另有一行 */
const TRIMS: Array<[RegExp, string]> = [
  [/^判为[^，。]+，[^，。]+，(?=相关原文)/, ''],
  [/先查这个账号在其他材料里有没有出现过，再/, '接着'],
  [/先查这个账号在其他材料里有没有出现过。/, ''],
  [/^没有判出风险，也?/, ''],
  [/规则和词库有遗漏，不能据此认定安全。/, ''],
  [/已?整段脱敏/g, '已打码'],
  [/脱敏/g, '打码'],
];

const shorten = (body: string) =>
  TRIMS.reduce((text, [from, to]) => text.replace(from, to), withoutRuleNote(body));

/** 报告里每条材料的说明，键是材料编号。没有单独写到的材料不在里面。 */
export function whyByMessage(
  snapshot: CaseSnapshot,
  messagesOf: (evidenceIds: string[]) => number[],
): Map<number, string> {
  const bodies = new Map<number, string>();
  const keep = (n: number, { body }: ReportSection) => {
    if (!bodies.has(n) && !isCountOnly(body)) bodies.set(n, shorten(body));
  };
  const chapters = reportChapters(snapshot, snapshot.report?.sections ?? []);
  for (const { number, section } of chapters) if (number) keep(number, section);
  // 大模型自己起标题的章节，只引用一条材料的，就是写那一条的
  for (const { section } of chapters) {
    const numbers = messagesOf(section.evidenceIds ?? []);
    if (numbers.length === 1) keep(numbers[0], section);
  }
  return bodies;
}
