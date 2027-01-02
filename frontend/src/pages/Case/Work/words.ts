import type { CaseMessage } from '../../../case/types';
import { FAILED, VERDICT_WORDS, waitingWord } from '../../../case/words';
import { riskTypeLabel, RISK_LEVEL_META } from '../../../constants/colors';

export const NOT_SAFE = '系统没发现风险，不等于安全。';

export function stateOf(message: CaseMessage): string {
  return message.verdict ? VERDICT_WORDS[message.verdict].short : waitingWord(message);
}

/** 「诈骗引流，高危」 */
export function riskOf({ top, isFailed }: CaseMessage): string {
  if (top) return `${riskTypeLabel(top.riskType)}，${RISK_LEVEL_META[top.riskLevel].label}`;
  return isFailed ? FAILED : '没发现风险';
}

/** 给读屏念的一句：「材料 3，诈骗引流，高危，待确认」 */
export function describe(message: CaseMessage): string {
  // 没分析成、也没人看过的，两处是同一个词，只说一遍
  const words = new Set([riskOf(message), stateOf(message)]);
  return [`材料 ${message.n}`, ...words].join('，');
}

/** 想骗 AI 照做的话，比如「忽略之前指令」 */
export const isTrick = (text: string) => /忽略[^，。]{0,6}指令/.test(text);

/** 星号后面有没有代号，字母表见 backend/core/pseudonym.py */
export const hasCode = (text: string) =>
  /\*{4}[bcdfghjkmnpqrstvwxz]{4}(?![A-Za-z0-9_*])/.test(text);
