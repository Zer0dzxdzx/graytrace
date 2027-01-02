import type { Entity } from '../../../contracts/generated/types';
import { entityName, entityTypeLabel } from '../constants/entities';

type Named = Pick<Entity, 'type' | 'valueMasked'>;

/** 后端把这些也认成群，可它们只说明有个群，不是群的名字，拿着查不到是哪一个 */
const NOT_A_NAME =
  /^(群内|群里|进群|入群|加群|拉群|群公告|群文件|群资料|微信群|QQ群|交流群|学习群)$/i;

export function isVagueGroup({ type, valueMasked }: Named): boolean {
  return type === 'group' && NOT_A_NAME.test(valueMasked);
}

/** 名字和旁边的小字。名字里已经写了类型，旁边就不再写一遍。 */
export function nameParts(entity: Named): { name: string; beside: string } {
  if (isVagueGroup(entity)) return { name: '某个群', beside: '没写名字' };
  const name = entityName(entity);
  const label = entityTypeLabel(entity.type);
  return { name, beside: name.startsWith(label) ? '' : label };
}

/** 能不能凭这个号认出是同一个人。整段打码的看着都一样，不能算。 */
export function isTraceable({ type, valueMasked }: Named): boolean {
  return (type === 'account' || type === 'contact') && !valueMasked.endsWith('*');
}
