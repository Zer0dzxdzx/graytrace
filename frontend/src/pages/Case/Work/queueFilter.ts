import type { CaseMessage } from '../../../case/types';

export type Only = 'all' | 'high' | 'open' | 'done';

/** 材料多过这个数才给筛选 */
export const MANY = 8;

const RULES: Record<Only, { label: string; has: (message: CaseMessage) => boolean }> = {
  all: { label: '全部', has: () => true },
  high: { label: '高危', has: ({ top }) => top?.riskLevel === 'high' },
  open: { label: '待确认', has: ({ top, verdict }) => Boolean(top) && !verdict },
  done: { label: '判过', has: ({ verdict }) => Boolean(verdict) },
};

export const isIn = (only: Only) => RULES[only].has;

export function queueTabs(messages: CaseMessage[]) {
  return (Object.keys(RULES) as Only[]).map((value) => ({
    value,
    label: RULES[value].label,
    count: messages.filter(RULES[value].has).length,
  }));
}
