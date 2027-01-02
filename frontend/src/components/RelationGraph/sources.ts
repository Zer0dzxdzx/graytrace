import type { CaseEntity, CaseMessage, CaseRelation, CaseView } from '../../case/types';
import { FAILED } from '../../case/words';
import type { MapSource } from './layout';

/** 一条关系只画一次。先找两头都出现过的那条材料，画在它下面。 */
function homeOf(
  { messages, sourceEntityId, targetEntityId }: CaseRelation,
  entities: Map<string, CaseEntity>,
): number {
  const ends = [entities.get(sourceEntityId)!, entities.get(targetEntityId)!];
  const cited = messages.length > 0 ? messages : ends[0].messages;
  return cited.find((n) => ends.every((end) => end.messages.includes(n))) ?? cited[0];
}

const SAME: Partial<Record<CaseEntity['type'], string>> = {
  account: '同一个号',
  contact: '同一个号',
  group: '同一个群',
  link: '同一个链接',
};

/** 这条材料里的对象已经画在材料 n 下面了：「同一个号，见材料 1」 */
export function seeElsewhere({ type }: CaseEntity, n: number): string {
  return SAME[type] ? `${SAME[type]}，见材料 ${n}` : `见材料 ${n}`;
}

/** 先说账号，再说群和链接，别的最后说 */
const SAME_ORDER = Object.keys(SAME);
const rankOf = ({ type }: CaseEntity) => SAME_ORDER.indexOf(type) + (type in SAME ? 0 : 99);

/** 每条材料和画在它下面的关系。一条都没有的，写清楚为什么。 */
export function mapSources({ messages, entities, relations }: CaseView): MapSource[] {
  const byId = new Map(entities.map((entity) => [entity.id, entity]));
  const homes = new Map(relations.map((relation) => [relation, homeOf(relation, byId)]));
  /** 对象画在了哪条材料下面 */
  const places = new Map(
    relations.flatMap((relation) =>
      [relation.sourceEntityId, relation.targetEntityId].map((id) => [id, homes.get(relation)!]),
    ),
  );

  function noteFor({ n, entityIds, isFailed }: CaseMessage): string {
    if (isFailed) return FAILED;
    const drawn = entityIds
      .map((id) => byId.get(id)!)
      .filter(({ id, isVague }) => places.has(id) && !isVague)
      .sort((a, b) => rankOf(a) - rankOf(b));
    if (drawn.length > 0) return seeElsewhere(drawn[0], places.get(drawn[0].id)!);
    const elsewhere = relations.find((relation) => relation.messages.includes(n));
    if (elsewhere) return `关系见材料 ${homes.get(elsewhere)}`;
    return entityIds.length > 0 ? '没有连出关系' : '没找到账号或群';
  }

  return messages.map((message) => {
    const { n } = message;
    const mine = relations.filter((relation) => homes.get(relation) === n);
    return {
      number: n,
      relations: mine.map(({ id, sourceEntityId, targetEntityId, relationType }) => ({
        id,
        source: sourceEntityId,
        target: targetEntityId,
        type: relationType,
      })),
      note: mine.length > 0 ? undefined : noteFor(message),
    };
  });
}

/** 图上有站的对象。没连出关系的不画，只在列表里。 */
export function drawnEntities({ relations }: CaseView): Set<string> {
  return new Set(
    relations.flatMap(({ sourceEntityId, targetEntityId }) => [sourceEntityId, targetEntityId]),
  );
}
