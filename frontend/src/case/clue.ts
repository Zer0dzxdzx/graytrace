import type { Entity } from '../../../contracts/generated/types';

const PAY_FIRST = /先款|先[付交转缴打]|保证金|押金|验证费|解冻/;

/** 系统没判出风险，抽查时却该先看的原因。没有就是 undefined。 */
export function clueOf(text: string, types: Set<Entity['type']>): string | undefined {
  if (types.has('slang')) return '有黑话';
  if (types.has('amount') && (types.has('account') || types.has('contact'))) return '有钱也有账号';
  return PAY_FIRST.test(text) ? '要先给钱' : undefined;
}
