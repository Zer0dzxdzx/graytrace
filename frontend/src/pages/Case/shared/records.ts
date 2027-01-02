import type { CaseEvent, ReviewDecision, ReviewDecisionValue } from '../../../api/cases';
import { buildCase } from '../../../case/buildCase';
import type { CaseMessage, CaseView, Verdict } from '../../../case/types';
import { reasonLabel, VERDICT_WORDS, waitingWord } from '../../../case/words';
import { relationMeta, riskTypeLabel } from '../../../constants/colors';

export interface RecordLine {
  key: string;
  /** 「材料 6：待确认，改为确认风险」 */
  text: string;
  /** 服务器记的时间 */
  at: string;
  /** 误报的原因、备注 */
  more: string[];
}

export interface CaseRecords {
  /** 从早到晚 */
  lines: RecordLine[];
  /** 开始逐次记录以前留下的判断，没有可信的时间：「材料 3 的诈骗引流：通过」 */
  older: string[];
}

export const OLDER_NOTE = '以前的判断，没有逐次记录。';

const OLD_WORDS: Record<ReviewDecisionValue, string> = {
  approved: '通过',
  rejected: '驳回',
  corrected: '改过',
};

/* ---------- 判的是哪一个 ---------- */

function findingName({ messages }: CaseView, id: string): string | undefined {
  for (const { n, findings } of messages) {
    const finding = findings.find((item) => item.id === id);
    if (finding) return `材料 ${n} 的${riskTypeLabel(finding.riskType)}`;
  }
  return undefined;
}

function relationName({ relations, entities }: CaseView, id: string): string | undefined {
  const relation = relations.find((item) => item.id === id);
  const nameOf = (entityId: string) => entities.find((entity) => entity.id === entityId)!.name;
  return (
    relation &&
    `${nameOf(relation.sourceEntityId)} ${relationMeta(relation.relationType).label} ${nameOf(relation.targetEntityId)}`
  );
}

const NAMES: Record<
  ReviewDecision['targetType'],
  (view: CaseView, id: string) => string | undefined
> = {
  message: ({ messages }, id) =>
    messages.filter((message) => message.id === id).map(({ n }) => `材料 ${n}`)[0],
  entity: ({ entities }, id) => entities.find((entity) => entity.id === id)?.name,
  risk: findingName,
  relation: relationName,
};

/** 「材料 3」「wx_****abc」「材料 3 的诈骗引流」。分析结果里找不到时只能写编号。 */
const nameOf = (
  view: CaseView,
  { targetType, targetId }: Pick<ReviewDecision, 'targetType' | 'targetId'>,
) => NAMES[targetType](view, targetId) ?? targetId;

/* ---------- 每一步写成一句话 ---------- */

const wordOf = (message: CaseMessage, verdict?: Verdict) =>
  verdict ? VERDICT_WORDS[verdict].log : waitingWord(message);

function verdictAfter({ top }: CaseMessage, { action, decision }: CaseEvent): Verdict | undefined {
  if (action === 'withdrawn') return undefined;
  if (top) return decision === 'approved' ? 'confirmed' : 'falseAlarm';
  return decision === 'approved' ? 'missed' : 'clear';
}

/** 第一次逐次记录之前，每条材料是什么样。旧案件先判在结论上，改判时要说得出原来是什么。 */
function wordsBefore({ snapshot }: CaseView, decisions: ReviewDecision[]): Map<string, string> {
  const { messages } = buildCase({
    analysisSnapshot: snapshot,
    reviewDecisions: decisions.filter(({ targetType }) => targetType === 'risk'),
  });
  return new Map(messages.map((message) => [message.id, wordOf(message, message.verdict)]));
}

const WHOLE_CASE: Partial<Record<CaseEvent['action'], string>> = {
  created: '新建案件',
  closed: '结案',
  reopened: '重新打开',
};

function recordLines(
  view: CaseView,
  decisions: ReviewDecision[],
  events: CaseEvent[],
): RecordLine[] {
  const words = wordsBefore(view, decisions);

  /** words 跟着一步步变，所以要从早到晚调 */
  const sentenceOf = (event: CaseEvent): string => {
    const { action, targetType, targetId, note } = event;
    if (action === 'renamed') return `改名为「${note}」`;
    if (!targetType || !targetId) return WHOLE_CASE[action] ?? action;
    const name = nameOf(view, { targetType, targetId });
    const message = view.messages.find(({ id }) => targetType === 'message' && id === targetId);
    if (!message) return action === 'decided' ? `清单里去掉 ${name}` : `${name} 放回清单`;
    const [from, to] = [words.get(targetId)!, wordOf(message, verdictAfter(message, event))];
    words.set(targetId, to);
    return from === to ? `${name}：${to}` : `${name}：${from}，改为${to}`;
  };

  return events.map((event) => {
    const more: string[] = [];
    if (event.reason) more.push(reasonLabel(event.reason));
    if (event.note && event.action !== 'renamed') more.push(event.note);
    return { key: String(event.seq), text: sentenceOf(event), at: event.at, more };
  });
}

export function caseRecords(
  view: CaseView,
  decisions: ReviewDecision[],
  events: CaseEvent[],
): CaseRecords {
  const recorded = new Set(events.map(({ targetType, targetId }) => `${targetType}:${targetId}`));
  return {
    lines: recordLines(view, decisions, events),
    older: decisions
      // 刚判、还没存上的也没有记录，但它没有时间，以前留下的都有
      .filter(
        ({ targetType, targetId, createdAt }) =>
          createdAt && !recorded.has(`${targetType}:${targetId}`),
      )
      .map(
        (item) =>
          `${nameOf(view, item)}：${OLD_WORDS[item.decision]}${item.note ? `，${item.note}` : ''}`,
      ),
  };
}
