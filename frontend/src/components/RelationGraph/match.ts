import { isHighEntity } from '../../case/buildCase';
import type { CaseEntity, CaseRelation, CaseView } from '../../case/types';
import { entityTypeLabel } from '../../constants/entities';

/** 点了图例里的哪一项：高危、出现在多条材料里的，或者某一种关系（写关系类型） */
export type LegendPick = 'high' | 'shared' | `relation:${string}`;

/** 符合条件的那些，别的都变淡 */
export interface MapMatch {
  entities: Set<string>;
  relations: Set<string>;
  messages: Set<number>;
}

/** 名字或者类型里有没有要找的字 */
export function isNamed({ name, type }: Pick<CaseEntity, 'name' | 'type'>, query: string): boolean {
  const wanted = query.trim().toLowerCase();
  return name.toLowerCase().includes(wanted) || entityTypeLabel(type).includes(wanted);
}

const isOfType = (relation: CaseRelation, pick: LegendPick) =>
  pick === `relation:${relation.relationType}`;

function pickedEntities(view: CaseView, pick: LegendPick | null): CaseEntity[] {
  if (pick === null) return view.entities;
  if (pick === 'high') return view.entities.filter((entity) => isHighEntity(view, entity));
  if (pick === 'shared') return view.entities.filter((entity) => entity.messages.length > 1);
  const ends = new Set(
    view.relations
      .filter((relation) => isOfType(relation, pick))
      .flatMap((relation) => [relation.sourceEntityId, relation.targetEntityId]),
  );
  return view.entities.filter((entity) => ends.has(entity.id));
}

/** 搜索和图例合在一起，找出符合条件的。什么条件都没有时返回 null。 */
export function matchMap(view: CaseView, query: string, pick: LegendPick | null): MapMatch | null {
  if (query.trim() === '' && pick === null) return null;
  const found = pickedEntities(view, pick).filter((entity) => isNamed(entity, query));
  const entities = new Set(found.map((entity) => entity.id));
  const isShown = (relation: CaseRelation) =>
    (!pick?.startsWith('relation:') || isOfType(relation, pick)) &&
    (entities.has(relation.sourceEntityId) || entities.has(relation.targetEntityId));
  // 高危材料里的词在别的材料里也会出现，那几条不跟着亮
  const isPicked = (n: number) =>
    pick !== 'high' ||
    (view.messages[n - 1].top?.riskLevel === 'high' &&
      view.messages[n - 1].verdict !== 'falseAlarm');
  return {
    entities,
    relations: new Set(view.relations.filter(isShown).map((relation) => relation.id)),
    messages: new Set(found.flatMap((entity) => entity.messages).filter(isPicked)),
  };
}
