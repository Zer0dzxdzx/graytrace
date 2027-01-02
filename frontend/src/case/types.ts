import type { EntityType, Relation, RiskFinding } from '../../../contracts/generated/types';
import type { CaseSnapshot, FalseAlarmReason } from '../api/cases';

/**
 * 人对一条材料的判断，没判过就是 undefined。
 * 系统判出风险的：confirmed 确认风险，falseAlarm 误报。没判出的：missed 其实有问题（人工补上），clear 看过没问题。
 */
export type Verdict = 'confirmed' | 'falseAlarm' | 'missed' | 'clear';

export interface CaseMessage {
  /** 「材料 3」的 3。每一页、地址里的 ?m= 和导出文件都用它 */
  n: number;
  /** 判断存在它上面，等于 cleanIntels[n - 1].id */
  id: string;
  /** 打过码的文字 */
  text: string;
  /** 消息是什么时候发的。导入时没带时间就没有 */
  time?: string;
  /** 回原系统找它的线索：「截图第 2 条」。没填就没有 */
  origin?: string;
  /** 这条材料的全部风险结论，最要紧的在前 */
  findings: RiskFinding[];
  /** 最要紧的那条结论，系统没发现风险就没有 */
  top?: RiskFinding;
  /** 分析时出了错，没有结果。这不是「没发现风险」，要人工看 */
  isFailed: boolean;
  /** 系统给的说明，没有就是空的 */
  why: string;
  entityIds: string[];
  /** 系统没发现风险，但和这条可疑材料用了同一个账号 */
  peer?: number;
  /** 系统没发现风险，但该先抽查，这是原因，见 clue.ts */
  clue?: string;
  verdict?: Verdict;
  /** 为什么是误报 */
  reason?: FalseAlarmReason;
  /** 什么时候判的，以服务器的记录为准。旧案件没有记录，就没有 */
  judgedAt?: string;
}

export interface CaseEntity {
  id: string;
  type: EntityType;
  valueMasked: string;
  /** 给人看的名字：「wx_****abc」「链接 ****」「某个群」 */
  name: string;
  /** 写在名字旁边的小字：「账号」「没写名字」。名字里已经有类型时是空的 */
  beside: string;
  /** 只知道有个群，不知道是哪个。不标红，也不交出去查 */
  isVague: boolean;
  /** 出现在哪几条材料里 */
  messages: number[];
  /** 人工去掉了，不交出去 */
  isRemoved: boolean;
}

export interface CaseRelation extends Relation {
  messages: number[];
}

export interface CaseCounts {
  /** 材料数 */
  messages: number;
  /** 有风险结论的 */
  risky: number;
  /** 其中高危 */
  high: number;
  /** 有风险、待确认 */
  open: number;
  /** 有风险、判过了。「已处理 done / risky」 */
  done: number;
  /** 系统没发现风险、也没看过 */
  unread: number;
  /** 没分析成、还没人看过 */
  failed: number;
  confirmed: number;
  falseAlarm: number;
  missed: number;
  clear: number;
}

/** 和前面某条一字不差、合并掉的一条。两个数都从 1 起 */
export interface MergedMessage {
  /** 放进来的第几条 */
  input: number;
  /** 合并到了哪条材料 */
  into: number;
}

/** 这个账号还出现在哪几条材料里。几个账号出现在同样几条里，就合成一项 */
export interface SharedAccounts {
  names: string[];
  others: number[];
}

export interface CaseView {
  /** 补齐了缺项的分析结果，画地图和写报告用 */
  snapshot: CaseSnapshot;
  /** 按材料编号排 */
  messages: CaseMessage[];
  /** 按处理的先后排：高危在前，再是没分析成的，没风险的放最后，其中和可疑材料共用账号的靠前 */
  queue: CaseMessage[];
  entities: CaseEntity[];
  relations: CaseRelation[];
  counts: CaseCounts;
}
