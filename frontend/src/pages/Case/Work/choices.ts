import type { CaseMessage, Verdict } from '../../../case/types';

interface Choice {
  label: string;
  verdict: Verdict;
}

/** 两个答案，顺序就是按键 1、2 */
export function choicesFor({ top }: CaseMessage): [Choice, Choice] {
  return top
    ? [
        { label: '确认风险', verdict: 'confirmed' },
        { label: '误报', verdict: 'falseAlarm' },
      ]
    : [
        { label: '有问题', verdict: 'missed' },
        { label: '看过，没问题', verdict: 'clear' },
      ];
}
