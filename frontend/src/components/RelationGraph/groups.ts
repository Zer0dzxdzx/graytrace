import type { MapRelation } from './layout';

/** 第一步：把关系拆成「中心 + 几支」，见 layout.ts 开头的说明。 */
interface Hop {
  relation: MapRelation;
  entityId: string;
}

export interface Group {
  center: string;
  arms: Hop[][];
}

const otherEnd = (relation: MapRelation, id: string) =>
  relation.source === id ? relation.target : relation.source;

/** 一支最长能有几个实体，由每行放得下几列决定。columns = 2 是手机：中心旁边只放一层。 */
function armLimit(columns: number, degree: number, used: number): number {
  if (columns <= 2) return 1;
  if (degree <= 2) return Math.max(1, columns - 1 - (used || degree - 1));
  return columns >= 5 ? Math.floor((columns - 5) / 2) + 1 : columns - 2;
}

/**
 * 每次取剩下的关系里连得最多的实体当中心，从它往外走。
 * 只有「一进一出」的实体才继续往下走；遇到另一个中心就停，留给它自己那一组。
 */
export function buildGroups(relations: MapRelation[], columns: number): Group[] {
  const links = new Map<string, MapRelation[]>();
  for (const relation of relations) {
    for (const id of new Set([relation.source, relation.target]))
      links.set(id, [...(links.get(id) ?? []), relation]);
  }

  const left = new Set(relations);
  const remaining = (id: string) => links.get(id)!.filter((relation) => left.has(relation));
  const groups: Group[] = [];

  while (left.size > 0) {
    let center = '';
    let degree = 0;
    for (const id of links.keys()) {
      const count = remaining(id).length;
      if (count > degree) [center, degree] = [id, count];
    }

    const seen = new Set([center]);
    const arms: Hop[][] = [];
    for (const first of remaining(center)) {
      if (!left.has(first)) continue;
      const limit = armLimit(columns, degree, arms[0]?.length ?? 0);
      const arm: Hop[] = [];
      let at = center;
      let next: MapRelation | undefined = first;
      while (next) {
        left.delete(next);
        at = otherEnd(next, at);
        arm.push({ relation: next, entityId: at });
        if (seen.has(at) || arm.length >= limit || links.get(at)!.length > 2) break;
        seen.add(at);
        next = remaining(at).find((relation) => links.get(otherEnd(relation, at))!.length <= 2);
      }
      seen.add(at);
      arms.push(arm);
    }
    groups.push({ center, arms });
  }
  return groups;
}
