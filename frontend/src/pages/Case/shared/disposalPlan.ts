import type { EntityType } from '../../../../../contracts/generated/types';
import { isTraceable } from '../../../case/names';
import type { CaseEntity, CaseMessage, CaseView } from '../../../case/types';
import type { Reviewed } from './reviewed';

interface Job {
  /** 「查账号」 */
  action: string;
  /** 为什么要查，只写进导出的文件 */
  reason: string;
}

export interface PlanTarget extends Job {
  /** 人工去掉的也在里面，随时能放回。导出时不写 */
  entity: CaseEntity;
  /** 还出现在哪几条材料里 */
  alsoIn: number[];
}

/** 认不出是哪一个的对象，只能回去看原文 */
interface Unclear {
  entity: CaseEntity;
  why: string;
}

/** 一条确认过的材料，和它里面要交出去的对象 */
export interface PlanRow {
  message: CaseMessage;
  targets: PlanTarget[];
  unclear: Unclear[];
}

/** 要查的一个对象，和它出自哪几条确认过的材料，最要紧的在前 */
export interface PlanObject extends Job {
  entity: CaseEntity;
  messages: CaseMessage[];
}

const CHECK_ACCOUNT: Job = { action: '查账号', reason: '看这个号还在哪里出现过，再定要不要封' };
const CHECK_PAYMENT: Job = {
  action: '查收款方式',
  reason: '这个号和一笔钱连着，查它怎么收款，再看它还在哪里出现过',
};

/** 账号、群、链接要交出去，按这个顺序排。黑话、金额这些没有要查的事 */
const JOBS: Array<[EntityType, Job]> = [
  ['account', CHECK_ACCOUNT],
  ['contact', CHECK_ACCOUNT],
  ['group', { action: '查群', reason: '找到群号，看还有哪些号在往里拉人' }],
  ['link', { action: '拦链接', reason: '先核对真实网址，再定要不要拦，不要直接打开' }],
];

/** 只剩星号：没有代号，也没有网址，两个放在一起分不出来 */
const isBlank = ({ valueMasked }: CaseEntity) => /^([a-z]+:\/\/)?[*\s]+$/i.test(valueMasked);

/** 为什么不能直接查。能查就是 null。 */
function unclearBecause(entity: CaseEntity): string | null {
  if (entity.isVague) return `原话只写了「${entity.valueMasked}」，没说是哪个群`;
  if (entity.type === 'link') return isBlank(entity) ? '网址整个打了码，认不出是哪个' : null;
  if (entity.type === 'group') return isBlank(entity) ? '群名整个打了码，认不出是哪个' : null;
  return isTraceable(entity) ? null : '号码整个打了码，认不出是哪个';
}

/** 每条确认过的材料一行，最要紧的在前。 */
export function buildDisposalPlan(
  view: CaseView,
  { confirmed }: Pick<Reviewed, 'confirmed'>,
): PlanRow[] {
  const numbers = new Set(confirmed.map(({ n }) => n));
  // 看全部确认过的材料，不只看这一条：同一个号在哪一行都是同一件事
  const paying = new Set(
    view.relations
      .filter(
        ({ relationType, messages }) =>
          relationType === 'transacts_via' && messages.some((n) => numbers.has(n)),
      )
      .flatMap(({ sourceEntityId, targetEntityId }) => [sourceEntityId, targetEntityId]),
  );

  return confirmed.map((message) => {
    const { n } = message;
    const row: PlanRow = { message, targets: [], unclear: [] };
    for (const [type, usual] of JOBS) {
      for (const entity of view.entities.filter(
        (item) => item.type === type && item.messages.includes(n),
      )) {
        const why = unclearBecause(entity);
        const job = usual === CHECK_ACCOUNT && paying.has(entity.id) ? CHECK_PAYMENT : usual;
        if (why === null)
          row.targets.push({
            entity,
            ...job,
            alsoIn: entity.messages.filter((other) => other !== n),
          });
        else if (!entity.isRemoved) row.unclear.push({ entity, why });
      }
    }
    return row;
  });
}

/** 一个对象一行，不管出现在几条材料里。交出去的清单和报告都用它。 */
export function toCheck(plan: PlanRow[]): PlanObject[] {
  const found = new Map<string, PlanObject>();
  for (const { message, targets } of plan) {
    for (const { entity, action, reason } of targets) {
      if (entity.isRemoved) continue;
      const messages = [...(found.get(entity.id)?.messages ?? []), message];
      found.set(entity.id, { entity, action, reason, messages });
    }
  }
  return [...found.values()];
}

/** 「材料 1、3」 */
export const numbersOf = (messages: CaseMessage[]) =>
  `材料 ${messages.map(({ n }) => n).join('、')}`;

/** 认不出是哪一个、要回去看原文的，逐个列出。 */
export function needsOriginal(plan: PlanRow[]): Array<Unclear & { message: CaseMessage }> {
  return plan.flatMap(({ message, unclear }) => unclear.map((item) => ({ message, ...item })));
}
