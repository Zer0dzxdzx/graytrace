import type { EntityType } from '../../../../../contracts/generated/types';
import { isHighEntity } from '../../../case/buildCase';
import { isTraceable } from '../../../case/names';
import type { CaseEntity, CaseView } from '../../../case/types';
import { isNamed } from '../../../components/RelationGraph/match';
import { entityTypeLabel } from '../../../constants/entities';

export interface ObjectRow {
  key: string;
  type: EntityType;
  name: string;
  /** 「没写名字」。类型另有一栏，不写在这里 */
  aside: string;
  isHigh: boolean;
  isRemoved: boolean;
  /** 图上和它直接连着的 */
  linked: string[];
  messages: number[];
}

/** 先看能直接拿去查的 */
const TO_CHECK = new Set<EntityType>(['account', 'contact', 'link', 'group']);

/** 名字和类型都一样的合成一行。只剩星号的看不出是不是同一个，各写各的。 */
function keyOf(entity: CaseEntity): string {
  return isTraceable(entity) || !entity.valueMasked.endsWith('*')
    ? `${entity.type} ${entity.name}`
    : entity.id;
}

const union = <T>(...lists: T[][]) => [...new Set(lists.flat())];

/** 每个对象连着谁 */
function linksOf({ entities, relations }: CaseView): Map<string, string[]> {
  const names = new Map(entities.map(({ id, name }) => [id, name]));
  const links = new Map<string, string[]>();
  const add = (id: string, other: string) =>
    links.set(id, union(links.get(id) ?? [], [names.get(other)!]));
  for (const { sourceEntityId, targetEntityId } of relations) {
    add(sourceEntityId, targetEntityId);
    add(targetEntityId, sourceEntityId);
  }
  return links;
}

/** 对象列表：高危在前，其中账号、群和链接又在前，再按最早出现在哪条材料里排。 */
export function objectRows(view: CaseView): ObjectRow[] {
  const links = linksOf(view);
  const rows = new Map<string, ObjectRow>();
  for (const entity of view.entities) {
    const key = keyOf(entity);
    const old = rows.get(key);
    rows.set(key, {
      key,
      type: entity.type,
      name: entity.name,
      aside: entity.isVague ? entity.beside : '',
      isHigh: isHighEntity(view, entity) || Boolean(old?.isHigh),
      isRemoved: entity.isRemoved && old?.isRemoved !== false,
      linked: union(old?.linked ?? [], links.get(entity.id) ?? []),
      messages: union(old?.messages ?? [], entity.messages).sort((a, b) => a - b),
    });
  }
  const weight = ({ isHigh, type }: ObjectRow) => (isHigh ? 2 + Number(TO_CHECK.has(type)) : 0);
  return [...rows.values()].sort((a, b) => weight(b) - weight(a) || a.messages[0] - b.messages[0]);
}

/** 只看哪一类：全部、某个类型，或者没有连线的 */
export type ObjectKind = 'all' | 'loose' | EntityType;

export interface ObjectFilter {
  query: string;
  kind: ObjectKind;
  /** 「2026-05-21」，空着就是不限。两头那天都算在内 */
  from: string;
  to: string;
}

const isOfKind = ({ type, linked }: ObjectRow, kind: ObjectKind) =>
  kind === 'all' || (kind === 'loose' ? linked.length === 0 : type === kind);

/** 一条消息是哪一天发的，按本地时区：「2026-05-21」 */
function dayOf(time: string): string {
  const date = new Date(time);
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 这批材料最早和最晚是哪一天。都没写时间就没有。 */
export function daysOf({ messages }: CaseView): { first: string; last: string } | null {
  const days = messages.flatMap(({ time }) => (time ? [dayOf(time)] : [])).sort();
  return days.length > 0 ? { first: days[0], last: days.at(-1)! } : null;
}

export function filterObjects(
  rows: ObjectRow[],
  { query, kind, from, to }: ObjectFilter,
  { messages }: CaseView,
): ObjectRow[] {
  const isInTime = (n: number) => {
    const { time } = messages[n - 1];
    return time !== undefined && (!from || dayOf(time) >= from) && (!to || dayOf(time) <= to);
  };
  return rows.filter(
    (row) =>
      isOfKind(row, kind) && isNamed(row, query) && ((!from && !to) || row.messages.some(isInTime)),
  );
}

/** 筛选用的几类，只列这批里有的。 */
export function objectTabs(
  rows: ObjectRow[],
): Array<{ value: ObjectKind; label: string; count: number }> {
  const types = [...new Set(rows.map(({ type }) => type))];
  const kinds: Array<[ObjectKind, string]> = [
    ['all', '全部'],
    ...types.map((type): [ObjectKind, string] => [type, entityTypeLabel(type)]),
    ['loose', '没有连线'],
  ];
  return kinds
    .map(([value, label]) => ({
      value,
      label,
      count: rows.filter((row) => isOfKind(row, value)).length,
    }))
    .filter(({ value, count }) => value === 'all' || count > 0);
}
