import type { FalseAlarmReason } from '../api/cases';
import type { CaseCounts, CaseMessage, Verdict } from './types';

interface VerdictWords {
  /** 列表一行的右边 */
  short: string;
  /** 判完以后的提示和状态 */
  long: string;
  /** 处理记录里 */
  log: string;
}

export const VERDICT_WORDS: Record<Verdict, VerdictWords> = {
  confirmed: { short: '已确认', long: '已确认风险', log: '确认风险' },
  falseAlarm: { short: '误报', long: '已标为误报', log: '误报' },
  missed: { short: '人工补上', long: '已人工补上', log: '有问题（人工补上）' },
  clear: { short: '看过', long: '看过，没问题', log: '看过，没问题' },
};

/** 分析时出了错、没有结果。每一页和导出的文件都用这个词，不能写成没发现风险、没找到账号 */
export const FAILED = '没分析成';

/** 系统没判出来、人看过标成有问题的有几条 */
export const missedWords = (missed: number) => `${missed} 条${VERDICT_WORDS.missed.short}`;

/** 还没人判过的材料现在怎么样 */
export function waitingWord({ top, isFailed }: Pick<CaseMessage, 'top' | 'isFailed'>): string {
  if (top) return '待确认';
  return isFailed ? FAILED : '没看过';
}

/** 风险以外还有几条要人看：「1 条没分析成，2 条没看过」。都看过了就是空的 */
export function leftWords({ failed, unread }: CaseCounts): string {
  return [failed > 0 ? `${failed} 条${FAILED}` : '', unread > 0 ? `${unread} 条没看过` : '']
    .filter(Boolean)
    .join('，');
}

/** 按钮上从 1 排到 4，顺序就是按键 */
export const FALSE_ALARM_REASONS: Array<{ value: FalseAlarmReason; label: string }> = [
  { value: 'normal', label: '正常聊天' },
  { value: 'evidence', label: '证据不够' },
  { value: 'slang', label: '黑话认错了' },
  { value: 'other', label: '其他' },
];

/** 服务器以后加了新原因、界面还不认识时，原样写出来。 */
export function reasonLabel(reason: string): string {
  return FALSE_ALARM_REASONS.find(({ value }) => value === reason)?.label ?? reason;
}

export const CLOSED_NOTE = '已结案，重新打开才能改';

/** 草稿上不能判的按钮旁边写这句 */
export const DRAFT_NOTE = '没存上，存好才能判';
