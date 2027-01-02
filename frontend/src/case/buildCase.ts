import type { RiskFinding } from '../../../contracts/generated/types';
import type { AnalysisCase, CaseEvent, CaseSnapshot, ReviewDecision } from '../api/cases';
import { LEVEL_RANK, rankFindings } from '../utils/rank';
import { clueOf } from './clue';
import { isTraceable, isVagueGroup, nameParts } from './names';
import type {
  CaseCounts,
  CaseEntity,
  CaseMessage,
  CaseView,
  MergedMessage,
  SharedAccounts,
  Verdict,
} from './types';
import { whyByMessage } from './why';

type CaseSource = Pick<AnalysisCase, 'analysisSnapshot' | 'reviewDecisions'> &
  Partial<Pick<AnalysisCase, 'events'>>;

/** 旧案件存的分析结果可能缺几项，补成空的。 */
function complete(snapshot: CaseSnapshot): CaseSnapshot {
  return {
    ...snapshot,
    cleanIntels: snapshot.cleanIntels ?? [],
    entities: snapshot.entities ?? [],
    relations: snapshot.relations ?? [],
    riskFindings: snapshot.riskFindings ?? [],
    evidenceItems: snapshot.evidenceItems ?? [],
    agentSteps: snapshot.agentSteps ?? [],
    materialNumbers: snapshot.materialNumbers ?? [],
    failedIntelIds: snapshot.failedIntelIds ?? [],
  };
}

/** 由证据编号找到是哪几条材料，从小到大。 */
function messageFinder({
  cleanIntels,
  evidenceItems,
}: CaseSnapshot): (evidenceIds: string[]) => number[] {
  const byMaterial = new Map(
    cleanIntels.flatMap(
      ({ id, rawIntelId }, i) =>
        [
          [id, i + 1],
          [rawIntelId, i + 1],
        ] as const,
    ),
  );
  const byEvidence = new Map(
    evidenceItems.map(({ id, sourceIntelId }) => [id, byMaterial.get(sourceIntelId)]),
  );
  return (evidenceIds) => {
    const numbers = evidenceIds.map((id) => byEvidence.get(id)).filter((n) => n !== undefined);
    return [...new Set(numbers)].sort((a, b) => a - b);
  };
}

/** 一条材料的判断。新案件判在材料上；旧案件判在结论上，全部通过算确认，全部驳回算误报。 */
function verdictOf(
  id: string,
  findings: RiskFinding[],
  decisions: Map<string, ReviewDecision>,
): Pick<CaseMessage, 'verdict' | 'reason'> {
  const isRisky = findings.length > 0;
  const own = decisions.get(`message:${id}`);
  if (own) {
    const isApproved = own.decision === 'approved';
    const verdict: Verdict = isRisky
      ? isApproved
        ? 'confirmed'
        : 'falseAlarm'
      : isApproved
        ? 'missed'
        : 'clear';
    return { verdict, reason: verdict === 'falseAlarm' ? (own.reason ?? undefined) : undefined };
  }
  const all = (decision: ReviewDecision['decision']) =>
    isRisky &&
    findings.every((finding) => decisions.get(`risk:${finding.id}`)?.decision === decision);
  if (all('approved')) return { verdict: 'confirmed' };
  return all('rejected') ? { verdict: 'falseAlarm' } : {};
}

/** 每条材料最后一次是什么时候判的。 */
function judgedTimes(events: CaseEvent[]): Map<string, string> {
  const judged = events.filter(
    ({ action, targetType }) => action === 'decided' && targetType === 'message',
  );
  return new Map(judged.map(({ targetId, at }) => [targetId!, at]));
}

/** 名字相同的账号算同一个，不管被认出来几次。 */
function accountPlaces(entities: CaseEntity[]): Map<string, number[]> {
  const places = new Map<string, number[]>();
  for (const { name, messages } of entities.filter(isTraceable)) {
    places.set(
      name,
      [...new Set([...(places.get(name) ?? []), ...messages])].sort((a, b) => a - b),
    );
  }
  return places;
}

function othersWithSameAccount(
  entities: CaseEntity[],
  places: Map<string, number[]>,
  n: number,
): SharedAccounts[] {
  const groups = new Map<string, { names: Set<string>; others: number[] }>();
  for (const { name } of entities.filter(
    (entity) => isTraceable(entity) && entity.messages.includes(n),
  )) {
    const others = places.get(name)!.filter((other) => other !== n);
    if (others.length === 0) continue;
    const group = groups.get(others.join()) ?? { names: new Set(), others };
    group.names.add(name);
    groups.set(others.join(), group);
  }
  return [...groups.values()].map(({ names, others }) => ({ names: [...names], others }));
}

function count(messages: CaseMessage[]): CaseCounts {
  const risky = messages.filter((message) => message.top);
  const judged = (verdict?: Verdict) =>
    messages.filter((message) => message.verdict === verdict).length;
  const open = risky.filter((message) => !message.verdict).length;
  const failed = messages.filter((message) => message.isFailed && !message.verdict).length;
  return {
    messages: messages.length,
    risky: risky.length,
    high: risky.filter((message) => message.top!.riskLevel === 'high').length,
    open,
    done: risky.length - open,
    unread: judged(undefined) - open - failed,
    failed,
    confirmed: judged('confirmed'),
    falseAlarm: judged('falseAlarm'),
    missed: judged('missed'),
    clear: judged('clear'),
  };
}

/** 先处理哪条：等级高的、把握大的在前，再是没分析成的；没风险的里面，和可疑材料共用账号的在前，再是有可疑说法的。 */
function inQueueOrder(a: CaseMessage, b: CaseMessage): number {
  const level = ({ top }: CaseMessage) => (top ? (LEVEL_RANK[top.riskLevel] ?? 0) : -1);
  return (
    level(b) - level(a) ||
    (b.top?.confidence ?? 0) - (a.top?.confidence ?? 0) ||
    Number(b.isFailed) - Number(a.isFailed) ||
    Number(Boolean(b.peer)) - Number(Boolean(a.peer)) ||
    Number(Boolean(b.clue)) - Number(Boolean(a.clue)) ||
    a.n - b.n
  );
}

/** 把服务器存的案件（分析结果 + 判断 + 记录）整理成各页要用的样子。 */
export function buildCase({ analysisSnapshot, reviewDecisions, events }: CaseSource): CaseView {
  const snapshot = complete(analysisSnapshot);
  const messagesOf = messageFinder(snapshot);
  const decisions = new Map(
    (reviewDecisions ?? []).map((decision) => [
      `${decision.targetType}:${decision.targetId}`,
      decision,
    ]),
  );
  const judgedAt = judgedTimes(events ?? []);
  const why = whyByMessage(snapshot, messagesOf);

  const entities = snapshot.entities
    .map(
      (entity): CaseEntity => ({
        id: entity.id,
        type: entity.type,
        valueMasked: entity.valueMasked,
        ...nameParts(entity),
        isVague: isVagueGroup(entity),
        messages: messagesOf(entity.evidenceIds),
        isRemoved: decisions.get(`entity:${entity.id}`)?.decision === 'rejected',
      }),
    )
    .filter((entity) => entity.messages.length > 0);
  const known = new Set(entities.map((entity) => entity.id));

  const findings = rankFindings(snapshot.riskFindings).map((finding) => ({
    finding,
    numbers: messagesOf(finding.evidenceIds),
  }));
  const riskyNumbers = new Set(findings.flatMap(({ numbers }) => numbers));
  const places = accountPlaces(entities);
  const failed = new Set(snapshot.failedIntelIds);

  const messages = snapshot.cleanIntels.map(({ id, cleanTextMasked }, i): CaseMessage => {
    const n = i + 1;
    const mine = findings
      .filter(({ numbers }) => numbers.includes(n))
      .map(({ finding }) => finding);
    const verdict = verdictOf(id, mine, decisions);
    const own = entities.filter((entity) => entity.messages.includes(n));
    return {
      n,
      id,
      text: cleanTextMasked,
      time: snapshot.messageTimes?.[i] || undefined,
      origin: snapshot.messageOrigins?.[i] || undefined,
      findings: mine,
      top: mine[0],
      isFailed: failed.has(id),
      why: why.get(n) ?? '',
      entityIds: own.map((entity) => entity.id),
      peer:
        mine.length > 0
          ? undefined
          : othersWithSameAccount(entities, places, n)
              .flatMap(({ others }) => others)
              .find((other) => riskyNumbers.has(other)),
      clue:
        mine.length > 0 ? undefined : clueOf(cleanTextMasked, new Set(own.map(({ type }) => type))),
      ...verdict,
      judgedAt: verdict.verdict && judgedAt.get(id),
    };
  });

  return {
    snapshot,
    messages,
    queue: [...messages].sort(inQueueOrder),
    entities,
    relations: snapshot.relations
      .filter(
        (relation) => known.has(relation.sourceEntityId) && known.has(relation.targetEntityId),
      )
      .map((relation) => ({ ...relation, messages: messagesOf(relation.evidenceIds) })),
    counts: count(messages),
  };
}

/** 合并掉的是哪几条。以前存的案件没记，就是空的。 */
export function mergedMessages({ materialNumbers = [] }: CaseSnapshot): MergedMessage[] {
  return materialNumbers.flatMap((into, i) =>
    into !== null && materialNumbers.indexOf(into) < i ? [{ input: i + 1, into }] : [],
  );
}

/** 没有能看见的字、没拿去分析的，是放进来的第几条。 */
export function blankInputs({ materialNumbers = [] }: CaseSnapshot): number[] {
  return materialNumbers.flatMap((n, i) => (n === null ? [i + 1] : []));
}

/** 材料 n 里的账号还出现在哪几条。 */
export function sharedAccounts({ entities }: CaseView, n: number): SharedAccounts[] {
  return othersWithSameAccount(entities, accountPlaces(entities), n);
}

/** 打开案件先看哪条：待确认的、没分析成的、没看过的，都判完了就是排在最前的。 */
export function firstToDo({ queue }: CaseView): CaseMessage | undefined {
  const waiting = queue.filter((message) => !message.verdict);
  return waiting.find((message) => message.top) ?? waiting[0] ?? queue[0];
}

/**
 * 判完材料 n 去哪条：先往下找，再从头找。有风险的判完只去下一条有风险的，没看过的要人自己点进去。
 * isShown 是右栏的筛选：正在看的那几条优先。没有下一条时返回 undefined。
 */
export function nextAfter(
  { queue }: CaseView,
  n: number,
  isShown: (message: CaseMessage) => boolean = () => true,
): CaseMessage | undefined {
  const at = queue.findIndex((message) => message.n === n);
  const waiting = [...queue.slice(at + 1), ...queue.slice(0, Math.max(at, 0))].filter(
    (message) => !message.verdict,
  );
  const nearest = (pool: CaseMessage[]) => pool.find(isShown) ?? pool[0];
  const risky = nearest(waiting.filter((message) => message.top));
  return queue[at]?.top ? risky : (nearest(waiting.filter((message) => !message.top)) ?? risky);
}

/** 要不要标红：出现在高危材料里，而且那条没被判成误报。 */
export function isHighEntity({ messages }: CaseView, entity: CaseEntity): boolean {
  return (
    !entity.isVague &&
    entity.messages.some(
      (n) => messages[n - 1].top?.riskLevel === 'high' && messages[n - 1].verdict !== 'falseAlarm',
    )
  );
}
