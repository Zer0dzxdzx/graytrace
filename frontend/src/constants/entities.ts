import type { EntityType } from '../../../contracts/generated/types';

/** 实体类型只用文字区分，不配颜色和图形。 */
export const ENTITY_TYPE_LABELS: Record<EntityType, string> = {
  account: '账号',
  group: '群组',
  link: '链接',
  platform: '平台',
  tool: '工具',
  amount: '金额',
  slang: '黑话',
  contact: '联系方式',
};

/** 遇到前端还不认识的类型，原样写出类型名。 */
export function entityTypeLabel(type: string): string {
  return ENTITY_TYPE_LABELS[type as EntityType] ?? type;
}

export function isBlankValue(valueMasked: string): boolean {
  return /^\*+$/.test(valueMasked);
}

/** 全打码的值只剩星号，带上类型才认得出是哪一个：链接 ****。 */
export function entityName({ type, valueMasked }: { type: string; valueMasked: string }): string {
  return isBlankValue(valueMasked) ? `${entityTypeLabel(type)} ${valueMasked}` : valueMasked;
}
