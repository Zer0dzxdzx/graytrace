import { riskTypeLabel, RISK_LEVEL_META } from '../../../constants/colors';
import { entityTypeLabel } from '../../../constants/entities';
import type { CaseMessage } from '../../../case/types';
import { needsOriginal, numbersOf, toCheck, type PlanRow } from '../shared/disposalPlan';

const HEAD = ['材料', '出处', '对象', '类型', '做什么', '为什么', '风险', '打码后的原话'];

/** 一条材料没有要查的对象，是因为什么 */
const NOTHING = '没有要查的账号、群或链接';
const REMOVED = '要查的对象都人工去掉了';

/** 以这些字符开头的格子，表格软件会当成公式执行，前面加一个单引号就只当文字 */
const csvCell = (text: string) => `"${text.replace(/^[=+\-@\t\r\n]/, "'$&").replace(/"/g, '""')}"`;

/** 几条材料写在一格里，一条一行，前面写上是哪条 */
const perMessage = (messages: CaseMessage[], write: (message: CaseMessage) => string) =>
  messages
    .map((message) => (messages.length > 1 ? `材料 ${message.n}：` : '') + write(message))
    .join('\n');

const riskOf = ({ top }: CaseMessage) =>
  top ? `${riskTypeLabel(top.riskType)}，${RISK_LEVEL_META[top.riskLevel].label}` : '人工补上';

/** 一行：出自哪几条，查什么，原话是什么 */
const line = (messages: CaseMessage[], ...what: [string, string, string, string]) => [
  numbersOf(messages),
  perMessage(messages, ({ origin }) => origin ?? '没填'),
  ...what,
  perMessage(messages, riskOf),
  perMessage(messages, ({ text }) => text),
];

/** 一个对象一行，要看原文的排在最后。什么都没认出来的材料也占一行，收到的人才知道有这条。 */
export function toCsv(plan: PlanRow[]): string {
  const objects = toCheck(plan);
  const unclear = needsOriginal(plan);
  const listed = new Set([
    ...objects.flatMap(({ messages }) => messages),
    ...unclear.map(({ message }) => message),
  ]);
  const rows = [
    ...objects.map(({ messages, entity, action, reason }) =>
      line(messages, entity.name, entityTypeLabel(entity.type), action, reason),
    ),
    ...plan
      .filter(({ message }) => !listed.has(message))
      .map(({ message, targets }) =>
        line([message], '', '', '看原文', targets.length > 0 ? REMOVED : NOTHING),
      ),
    ...unclear.map(({ message, entity, why }) =>
      line([message], entity.name, entityTypeLabel(entity.type), '看原文', why),
    ),
  ];
  // 开头的 BOM 让 Excel 按 UTF-8 读，不然中文是乱码
  return `\ufeff${[HEAD, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
}

/** 贴进聊天或工单的文字，一个对象一行。 */
export function toCopyText(plan: PlanRow[]): string {
  return toCheck(plan)
    .map(({ messages, entity, action }) => `${action}：${entity.name}（${numbersOf(messages)}）`)
    .join('\n');
}
