import type { Entity, PageData, RiskFinding } from '../../../contracts/generated/types';
import type {
  AnalysisCase,
  CaseEvent,
  CaseListItem,
  CaseProgress,
  CaseSnapshot,
  DecisionRequest,
  ReviewDecision,
} from '../api/cases';
import { useAnalysisStore } from '../store/analysisStore';
import { buildCase } from './buildCase';

interface SampleMessage {
  text: string;
  /** 这条里认出的对象。值相同就是同一个实体 */
  has?: Array<[type: Entity['type'], value: string]>;
  risks?: Array<Pick<RiskFinding, 'riskLevel'> & Partial<RiskFinding>>;
  /** 报告里写它的那一段 */
  says?: string;
  /** 分析时出了错，没有结果 */
  isFailed?: boolean;
}

/** 测试用：按材料写，编号自动配好。第 n 条的编号是 m1、m2……，结论是 m1-risk1，实体是 entity-值。 */
export function snapshotOf(messages: SampleMessage[]): CaseSnapshot {
  const entities = new Map<string, Entity>();
  messages.forEach(({ has = [] }, i) =>
    has.forEach(([type, valueMasked]) => {
      const id = `entity-${valueMasked}`;
      const entity = entities.get(id) ?? {
        id,
        type,
        valueMasked,
        confidence: 0.9,
        evidenceIds: [],
      };
      entities.set(id, { ...entity, evidenceIds: [...entity.evidenceIds, `ev${i + 1}`] });
    }),
  );
  return {
    cleanIntels: messages.map(({ text }, i) => ({
      id: `m${i + 1}`,
      rawIntelId: `raw${i + 1}`,
      cleanTextMasked: text,
      redactionStatus: 'redacted',
      piiFlags: [],
    })),
    materialNumbers: messages.map((_, i) => i + 1),
    failedIntelIds: messages.flatMap(({ isFailed }, i) => (isFailed ? [`m${i + 1}`] : [])),
    entities: [...entities.values()],
    relations: [],
    riskFindings: messages.flatMap(({ risks = [] }, i) =>
      risks.map((risk, k) => ({
        id: `m${i + 1}-risk${k + 1}`,
        riskType: 'fraud_traffic' as const,
        confidence: 0.8,
        evidenceIds: [`ev${i + 1}`],
        ...risk,
      })),
    ),
    evidenceItems: messages.map(({ text }, i) => ({
      id: `ev${i + 1}`,
      sourceIntelId: `raw${i + 1}`,
      quoteMasked: text,
      evidenceType: 'source_quote',
      createdAt: '2026-05-21T09:00:00Z',
    })),
    agentSteps: [],
    report: {
      id: 'rpt-1',
      title: '研判报告',
      sections: messages.map(({ says = '' }, i) => ({
        heading: '风险摘要',
        body: says,
        evidenceIds: [`ev${i + 1}`],
      })),
      evidenceIds: [],
      qualityIssues: [],
      createdAt: '2026-05-21T09:00:00Z',
    },
  };
}

/** 测试用：像刚打开的标签页，什么案件都没开过。 */
export const forgetAll = () => useAnalysisStore.setState(useAnalysisStore.getInitialState());

/** 一条高危、两条中危、一条没发现风险但和高危用同一个号、一条什么都没有。 */
export const SAMPLE_MESSAGES: SampleMessage[] = [
  {
    text: '这边有个内部学习群，加 wx_****abc。',
    has: [
      ['group', '内部学习群'],
      ['account', 'wx_****abc'],
    ],
    risks: [{ riskLevel: 'medium', confidence: 0.8 }],
  },
  { text: '今天天气不错。' },
  {
    text: '老师带着做首单，加 wx_****teach31 进群。',
    has: [
      ['account', 'wx_****teach31'],
      ['group', '进群'],
    ],
    risks: [{ riskLevel: 'high', confidence: 0.95 }],
  },
  { text: '备用号 wx_****teach31，满了找我。', has: [['account', 'wx_****teach31']] },
  {
    text: '先联系 **** 领资料。',
    has: [['contact', '****']],
    risks: [{ riskLevel: 'medium', confidence: 0.76 }],
  },
];

/** 一条没发现风险，一条没分析成，一条高危。 */
export const WITH_FAILED: SampleMessage[] = [
  { text: '今天天气不错。' },
  {
    text: '老地方见，懂的来。',
    says: '这条材料分析时出了错，没有结果，要人工看一遍。',
    isFailed: true,
  },
  SAMPLE_MESSAGES[2],
];

/** 服务器里的一个案件，没判过。 */
export function caseOf(
  messages: SampleMessage[] = SAMPLE_MESSAGES,
  rest: Partial<AnalysisCase> = {},
): AnalysisCase {
  return {
    id: 'c1',
    title: '学习群引流',
    status: 'new',
    analysisSnapshot: snapshotOf(messages),
    reviewDecisions: [],
    events: [{ seq: 1, at: '2026-05-21T09:00:00Z', action: 'created' }],
    createdAt: '2026-05-21T09:00:00Z',
    updatedAt: '2026-05-21T09:00:00Z',
    closedAt: null,
    ...rest,
  };
}

export const onMessage = (
  n: number,
  decision: ReviewDecision['decision'],
  more: Partial<ReviewDecision> = {},
): ReviewDecision => ({ targetType: 'message', targetId: `m${n}`, decision, ...more });

type DecisionBody = DecisionRequest & { title: string };
type Refusal = { status: number; detail: string };

/** 内存里的假后端：只认案件接口，会拒绝什么、说什么话跟真的一样，时间固定往后走。 */
export class FakeCaseServer {
  cases = new Map<string, AnalysisCase>();
  /** 收到的请求，按先后：「POST /api/cases/c1/decisions」 */
  requests: Array<{ line: string; body: unknown }> = [];
  /** 下几个请求照这样失败，用一个少一个。null 表示这一个正常 */
  failures: Array<Refusal | 'offline' | null> = [];
  private seq = 100;

  constructor(...cases: AnalysisCase[]) {
    cases.forEach((item) => this.cases.set(item.id, item));
  }

  fetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const path = String(input);
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    this.requests.push({ line: `${method} ${path}`, body });

    const failure = this.failures.shift();
    if (failure === 'offline') throw new TypeError('Failed to fetch');
    if (failure) return refuse(failure);

    const [, , , caseId, action = method] = path.split('/');
    if (!caseId) return method === 'GET' ? ok(this.list()) : this.create(body);
    const found = this.cases.get(caseId);
    if (!found) return refuse({ status: 404, detail: '没有这个案件' });
    if (action === 'GET') return ok(found);
    if (action === 'DELETE') {
      this.cases.delete(caseId);
      return ok({ deleted: true });
    }
    const refusal = refusalOf(found, action, body);
    return refusal ? refuse(refusal) : ok(this.change(found, action, body));
  };

  /** 只看改动，不看读取 */
  get writes(): string[] {
    return this.requests.map(({ line }) => line).filter((line) => !line.startsWith('GET'));
  }

  private list(): PageData<CaseListItem> {
    const items = [...this.cases.values()]
      .map(listItemOf)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { items, total: items.length, page: 1, pageSize: 50 };
  }

  private create(body: Pick<AnalysisCase, 'title' | 'analysisSnapshot'>): Response {
    if (this.cases.size >= 50)
      return refuse({ status: 409, detail: '最多存 50 个案件，先删几个再存' });
    const { seq, at } = this.tick();
    const made = caseOf([], {
      id: `new${this.cases.size + 1}`,
      events: [{ seq, at, action: 'created' }],
      createdAt: at,
      updatedAt: at,
      ...body,
    });
    this.cases.set(made.id, made);
    return ok(made);
  }

  private change(before: AnalysisCase, action: string, body: DecisionBody): CaseProgress {
    const { seq, at } = this.tick();
    const { event, ...changed } = CHANGES[action](before, body, at);
    const after: AnalysisCase = {
      ...before,
      ...changed,
      updatedAt: at,
      events: [...before.events, { seq, at, ...event }],
    };
    this.cases.set(before.id, after);
    return progressOf(after);
  }

  private tick() {
    const seq = this.seq++;
    return { seq, at: new Date(Date.UTC(2026, 5, 1, 9, seq)).toISOString() };
  }
}

const ok = <T>(data: T) => Response.json({ ok: true, data, error: null });
const refuse = ({ status, detail }: Refusal) => Response.json({ detail }, { status });

function progressOf(item: AnalysisCase): CaseProgress {
  const progress: Partial<AnalysisCase> = { ...item };
  delete progress.analysisSnapshot;
  return progress as CaseProgress;
}

function listItemOf(item: AnalysisCase): CaseListItem {
  const { messages, queue, counts, snapshot } = buildCase(item);
  const worst = queue.find(({ top, verdict }) => top && verdict !== 'falseAlarm');
  return {
    id: item.id,
    title: item.title,
    status: item.status,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    closedAt: item.closedAt,
    reportId: snapshot.report?.id ?? null,
    messageCount: counts.messages,
    suspiciousCount: counts.risky,
    highCount: counts.high,
    openCount: counts.open,
    openHighCount: messages.filter(({ top, verdict }) => top?.riskLevel === 'high' && !verdict)
      .length,
    unreadCount: counts.unread,
    failedCount: counts.failed,
    missedCount: counts.missed,
    topRisk: worst?.top
      ? {
          level: worst.top.riskLevel,
          riskType: worst.top.riskType,
          messageNumber: worst.n,
          quoteMasked: worst.text,
        }
      : null,
  };
}

/** 真的后端不会照做的几种情况。 */
function refusalOf(
  item: AnalysisCase,
  action: string,
  { targetType, targetId }: DecisionBody = {} as DecisionBody,
): Refusal | null {
  const { snapshot, counts } = buildCase(item);
  if (action === 'close' && counts.open > 0)
    return { status: 409, detail: `还有 ${counts.open} 条风险没判，判完才能结案` };
  if (action !== 'decisions') return null;
  if (item.status === 'closed') return { status: 409, detail: '已结案，重新打开才能改' };
  const targets = targetType === 'message' ? snapshot.cleanIntels : snapshot.entities;
  return targets.some(({ id }) => id === targetId)
    ? null
    : { status: 422, detail: '这个案件里没有这条材料或对象' };
}

type Changed = Partial<AnalysisCase> & { event: Omit<CaseEvent, 'seq' | 'at'> };

const CHANGES: Record<string, (before: AnalysisCase, body: DecisionBody, at: string) => Changed> = {
  decisions: ({ reviewDecisions }, { targetType, targetId, decision, reason, note = '' }) => {
    const others = reviewDecisions.filter(
      (item) => item.targetType !== targetType || item.targetId !== targetId,
    );
    if (decision === 'withdrawn') {
      return {
        status: 'in_review',
        reviewDecisions: others,
        event: { action: 'withdrawn', targetType, targetId, note },
      };
    }
    return {
      status: 'in_review',
      reviewDecisions: [...others, { targetType, targetId, decision, reason, note }],
      event: { action: 'decided', targetType, targetId, decision, reason, note },
    };
  },
  close: (_before, _body, closedAt) => ({
    status: 'closed',
    closedAt,
    event: { action: 'closed' },
  }),
  reopen: () => ({ status: 'in_review', closedAt: null, event: { action: 'reopened' } }),
  PATCH: (_before, { title }) => ({ title, event: { action: 'renamed', note: title } }),
};
