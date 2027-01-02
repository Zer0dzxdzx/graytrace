import { describe, expect, it } from 'vitest';
import type { ReviewDecision } from '../api/cases';
import {
  blankInputs,
  buildCase,
  firstToDo,
  isHighEntity,
  mergedMessages,
  nextAfter,
  sharedAccounts,
} from './buildCase';
import { caseOf, onMessage, SAMPLE_MESSAGES, snapshotOf, WITH_FAILED } from './fixtures';

const view = (decisions: ReviewDecision[] = []) =>
  buildCase(caseOf(SAMPLE_MESSAGES, { reviewDecisions: decisions }));
const onRisk = (id: string, decision: ReviewDecision['decision']): ReviewDecision => ({
  targetType: 'risk',
  targetId: id,
  decision,
});

describe('材料', () => {
  it('numbers messages from 1 in the order they were kept, with their text and id', () => {
    expect(view().messages.map(({ n, id }) => [n, id])).toEqual([
      [1, 'm1'],
      [2, 'm2'],
      [3, 'm3'],
      [4, 'm4'],
      [5, 'm5'],
    ]);
    expect(view().messages[1].text).toBe('今天天气不错。');
  });

  it('keeps every finding of a message, the most serious first', () => {
    const { messages } = buildCase(
      caseOf([
        {
          text: '带单，也卖号。',
          risks: [
            { riskLevel: 'medium', riskType: 'account_trade', confidence: 0.9 },
            { riskLevel: 'high', confidence: 0.7 },
            { riskLevel: 'high', riskType: 'job_scam', confidence: 0.8 },
          ],
        },
      ]),
    );
    expect(messages[0].findings.map(({ riskType }) => riskType)).toEqual([
      'job_scam',
      'fraud_traffic',
      'account_trade',
    ]);
    expect(messages[0].top?.riskType).toBe('job_scam');
  });

  it('leaves a message without findings without a top finding', () => {
    const { findings, top, verdict } = view().messages[1];
    expect({ findings, top, verdict }).toEqual({
      findings: [],
      top: undefined,
      verdict: undefined,
    });
  });

  it('puts a finding on every message its evidence comes from', () => {
    const snapshot = snapshotOf([{ text: '甲' }, { text: '乙' }, { text: '丙' }]);
    snapshot.riskFindings = [
      {
        id: 'r',
        riskType: 'other',
        riskLevel: 'low',
        confidence: 0.5,
        evidenceIds: ['ev3', 'ev1', 'unknown'],
      },
    ];
    const { messages, counts } = buildCase(caseOf([], { analysisSnapshot: snapshot }));
    expect(messages.map(({ findings }) => findings.length)).toEqual([1, 0, 1]);
    expect(counts.risky).toBe(2);
  });

  it('shows a time and an origin only when the input had them', () => {
    const item = caseOf();
    item.analysisSnapshot.messageTimes = ['2026-05-20T08:00:00Z', null];
    item.analysisSnapshot.messageOrigins = [null, '截图第 2 条'];
    const { messages } = buildCase(item);
    expect(messages.map(({ time }) => time)).toEqual([
      '2026-05-20T08:00:00Z',
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(messages.map(({ origin }) => origin)).toEqual([
      undefined,
      '截图第 2 条',
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe('说明', () => {
  const why = (says: string, text = '老师带着做首单体验') =>
    buildCase(caseOf([{ text, says, risks: [{ riskLevel: 'high' }] }, { text: '别的' }]))
      .messages[0].why;

  it('drops what the page already says elsewhere', () => {
    expect(
      why(
        '判为诈骗引流，高危，相关原文有「老师带着做首单体验」。留下的账号是 wx_****abc。先查这个账号在其他材料里有没有出现过，再弄清进的是哪个群。（本段由规则写成，不是大模型写的）',
      ),
    ).toBe('相关原文有「老师带着做首单体验」。留下的账号是 wx_****abc。接着弄清进的是哪个群。');
    expect(
      why(
        '没有判出风险，也没有提取到任何线索。规则和词库有遗漏，不能据此认定安全。（本段由规则写成，不是大模型写的）',
      ),
    ).toBe('没有提取到任何线索。');
  });

  it('says 打码 instead of 脱敏', () => {
    expect(why('联系方式已整段脱敏，链接地址已脱敏。')).toBe('联系方式已打码，链接地址已打码。');
  });

  it('takes the detail chapter, not the overall summary, when the report has both', () => {
    const item = caseOf([{ text: '甲' }]);
    item.analysisSnapshot.report!.sections = [
      { heading: '风险摘要', body: '一共 1 条。', evidenceIds: ['ev1'] },
      { heading: '情报 raw1 明细', body: '只说甲。', evidenceIds: ['ev1'] },
    ];
    expect(buildCase(item).messages[0].why).toBe('只说甲。');
  });

  it('finds the chapter by its evidence when the report uses its own headings, and never by guessing', () => {
    const item = caseOf([{ text: '甲' }, { text: '乙' }]);
    item.analysisSnapshot.report!.sections = [
      { heading: '总体情况', body: '两条都说。', evidenceIds: ['ev1', 'ev2'] },
      { heading: '乙的问题', body: '只说乙。', evidenceIds: ['ev2'] },
    ];
    expect(buildCase(item).messages.map(({ why: text }) => text)).toEqual(['', '只说乙。']);
  });

  it('is empty when there is no report, or the report only counts things', () => {
    const item = caseOf([{ text: '甲', says: '共发现 3 个实体、1 个风险点。' }]);
    expect(buildCase(item).messages[0].why).toBe('');
    item.analysisSnapshot.report = null;
    expect(buildCase(item).messages[0].why).toBe('');
  });
});

describe('对象', () => {
  it('calls a group without a real name 某个群, and never marks it high', () => {
    const { entities } = view();
    const vague = entities.find(({ valueMasked }) => valueMasked === '进群')!;
    expect(vague).toMatchObject({ name: '某个群', beside: '没写名字', isVague: true });
    expect(isHighEntity(view(), vague)).toBe(false);
    expect(entities.find(({ valueMasked }) => valueMasked === '内部学习群')).toMatchObject({
      name: '内部学习群',
      beside: '群组',
      isVague: false,
    });
  });

  it('writes the type once when the name already has it', () => {
    expect(view().entities.find(({ type }) => type === 'contact')).toMatchObject({
      name: '联系方式 ****',
      beside: '',
    });
  });

  it('marks an account high while one of its messages is high, until that one is judged a false alarm', () => {
    const teacher = (decisions: ReviewDecision[]) => {
      const built = view(decisions);
      return isHighEntity(built, built.entities.find(({ name }) => name === 'wx_****teach31')!);
    };
    expect(teacher([])).toBe(true);
    expect(teacher([onMessage(3, 'rejected')])).toBe(false);
  });

  it('keeps a removed object, flagged, so it can be put back', () => {
    const removed: ReviewDecision = {
      targetType: 'entity',
      targetId: 'entity-wx_****abc',
      decision: 'rejected',
    };
    expect(
      view([removed])
        .entities.filter(({ isRemoved }) => isRemoved)
        .map(({ name }) => name),
    ).toEqual(['wx_****abc']);
  });
});

describe('同一个账号', () => {
  it('lists the other messages an account appears in, joining accounts that travel together', () => {
    const has: Array<['account', string]> = [
      ['account', 'wx_****aa11'],
      ['account', 'tg_****bb22'],
    ];
    const built = buildCase(
      caseOf([
        { text: '一', has },
        { text: '二', has: [...has, ['account', 'qq_****cc33']] },
        { text: '三', has: [['account', 'qq_****cc33']] },
      ]),
    );
    expect(sharedAccounts(built, 2)).toEqual([
      { names: ['wx_****aa11', 'tg_****bb22'], others: [1] },
      { names: ['qq_****cc33'], others: [3] },
    ]);
    expect(sharedAccounts(built, 1)).toEqual([
      { names: ['wx_****aa11', 'tg_****bb22'], others: [2] },
    ]);
  });

  it('does not treat fully masked numbers as the same account', () => {
    const built = buildCase(
      caseOf([
        { text: '一', has: [['account', 'wx_****']] },
        { text: '二', has: [['account', 'wx_****']], risks: [{ riskLevel: 'high' }] },
      ]),
    );
    expect(sharedAccounts(built, 1)).toEqual([]);
    expect(built.messages[0].peer).toBeUndefined();
  });

  it('points an unread message to the risky one that uses the same account', () => {
    expect(view().messages.map(({ peer }) => peer)).toEqual([
      undefined,
      undefined,
      undefined,
      3,
      undefined,
    ]);
  });
});

describe('先后和数字', () => {
  it('queues high risk first, then the rest by certainty, then unread ones that share an account', () => {
    expect(view().queue.map(({ n }) => n)).toEqual([3, 1, 5, 4, 2]);
  });

  it('puts unread messages that sound wrong before the everyday ones', () => {
    const { queue } = buildCase(
      caseOf([{ text: '今天天气不错。' }, { text: '先交押金。' }, { text: '晚上吃什么？' }]),
    );
    expect(queue.map(({ n, clue }) => [n, clue])).toEqual([
      [2, '要先给钱'],
      [1, undefined],
      [3, undefined],
    ]);
  });

  it('keeps the queue in place while messages are judged', () => {
    expect(
      view([onMessage(3, 'approved'), onMessage(4, 'rejected')]).queue.map(({ n }) => n),
    ).toEqual([3, 1, 5, 4, 2]);
  });

  it('counts what is open, unread, done and high', () => {
    expect(view().counts).toEqual({
      messages: 5,
      risky: 3,
      high: 1,
      open: 3,
      done: 0,
      unread: 2,
      failed: 0,
      confirmed: 0,
      falseAlarm: 0,
      missed: 0,
      clear: 0,
    });
    expect(
      view([
        onMessage(3, 'approved'),
        onMessage(1, 'rejected'),
        onMessage(4, 'approved'),
        onMessage(2, 'rejected'),
      ]).counts,
    ).toEqual({
      messages: 5,
      risky: 3,
      high: 1,
      open: 1,
      done: 2,
      unread: 0,
      failed: 0,
      confirmed: 1,
      falseAlarm: 1,
      missed: 1,
      clear: 1,
    });
  });

  it('starts at the first open risk, then at the first unread message, then at the top', () => {
    const risks = [onMessage(3, 'approved'), onMessage(1, 'approved'), onMessage(5, 'approved')];
    expect(firstToDo(view())?.n).toBe(3);
    expect(firstToDo(view(risks.slice(0, 1)))?.n).toBe(1);
    expect(firstToDo(view(risks))?.n).toBe(4);
    expect(firstToDo(view([...risks, onMessage(2, 'rejected'), onMessage(4, 'rejected')]))?.n).toBe(
      3,
    );
  });

  it('goes down the queue after a risk, wraps around, and stops before the unread ones', () => {
    expect(nextAfter(view([onMessage(3, 'approved')]), 3)?.n).toBe(1);
    expect(nextAfter(view([onMessage(5, 'approved')]), 5)?.n).toBe(3);
    expect(
      nextAfter(
        view([onMessage(3, 'approved'), onMessage(1, 'approved'), onMessage(5, 'approved')]),
        5,
      ),
    ).toBeUndefined();
  });

  it('goes to the next unread message after an unread one, then back to open risks', () => {
    expect(nextAfter(view([onMessage(4, 'rejected')]), 4)?.n).toBe(2);
    expect(nextAfter(view([onMessage(4, 'rejected'), onMessage(2, 'rejected')]), 2)?.n).toBe(3);
  });

  it('prefers what the list is showing', () => {
    expect(nextAfter(view([onMessage(3, 'approved')]), 3, ({ n }) => n === 5)?.n).toBe(5);
    expect(nextAfter(view([onMessage(3, 'approved')]), 3, () => false)?.n).toBe(1);
  });
});

describe('没分析成的', () => {
  const failedCase = (decisions: ReviewDecision[] = []) =>
    buildCase(caseOf(WITH_FAILED, { reviewDecisions: decisions }));

  it('marks the message, and queues it after the risks and before the calm ones', () => {
    const { messages, queue } = failedCase();
    expect(messages.map(({ isFailed }) => isFailed)).toEqual([false, true, false]);
    expect(queue.map(({ n }) => n)).toEqual([3, 2, 1]);
  });

  it('counts it apart from the unread ones, until somebody has looked at it', () => {
    expect(failedCase().counts).toMatchObject({ failed: 1, unread: 1 });
    expect(failedCase([onMessage(2, 'rejected')]).counts).toMatchObject({
      failed: 0,
      unread: 1,
      clear: 1,
    });
    expect(failedCase([onMessage(2, 'approved')]).counts).toMatchObject({ failed: 0, missed: 1 });
  });

  it('comes first once the risks are judged', () => {
    expect(firstToDo(failedCase([onMessage(3, 'approved')]))?.n).toBe(2);
    expect(nextAfter(failedCase([onMessage(3, 'approved')]), 1)?.n).toBe(2);
  });
});

it('tells which inputs were repeats and which had nothing to read', () => {
  const snapshot = { ...snapshotOf(WITH_FAILED), materialNumbers: [null, 1, 2, null, 1, 3] };
  expect(mergedMessages(snapshot)).toEqual([{ input: 5, into: 1 }]);
  expect(blankInputs(snapshot)).toEqual([1, 4]);
});

describe('判断', () => {
  it('reads the same decision differently for messages with and without a finding', () => {
    const verdicts = view([
      onMessage(1, 'approved'),
      onMessage(3, 'rejected', { reason: 'evidence' }),
      onMessage(2, 'approved'),
      onMessage(4, 'rejected'),
    ]).messages;
    expect(verdicts.map(({ verdict }) => verdict)).toEqual([
      'confirmed',
      'missed',
      'falseAlarm',
      'clear',
      undefined,
    ]);
    expect(verdicts.map(({ reason }) => reason)).toEqual([
      undefined,
      undefined,
      'evidence',
      undefined,
      undefined,
    ]);
  });

  it('takes the time of the last judgement from the server log only', () => {
    const decided = (seq: number, at: string) => ({
      seq,
      at,
      action: 'decided' as const,
      targetType: 'message' as const,
      targetId: 'm3',
    });
    const reviewDecisions = [onMessage(3, 'approved', { createdAt: '1999-01-01T00:00:00Z' })];
    expect(
      buildCase(
        caseOf(SAMPLE_MESSAGES, {
          reviewDecisions,
          events: [decided(2, '2026-06-01T09:00:00Z'), decided(3, '2026-06-01T10:00:00Z')],
        }),
      ).messages[2].judgedAt,
    ).toBe('2026-06-01T10:00:00Z');
    expect(
      buildCase(caseOf(SAMPLE_MESSAGES, { reviewDecisions })).messages[2].judgedAt,
    ).toBeUndefined();
  });
});

describe('旧案件', () => {
  const TWO_RISKS = [
    { text: '甲', risks: [{ riskLevel: 'high' as const }, { riskLevel: 'low' as const }] },
    { text: '乙' },
  ];
  const old = (reviewDecisions: ReviewDecision[]) =>
    buildCase({ analysisSnapshot: snapshotOf(TWO_RISKS), reviewDecisions }).messages[0];

  it('counts a message as confirmed when all its risks were approved, and as a false alarm when all were rejected', () => {
    expect(old([onRisk('m1-risk1', 'approved'), onRisk('m1-risk2', 'approved')]).verdict).toBe(
      'confirmed',
    );
    expect(old([onRisk('m1-risk1', 'rejected'), onRisk('m1-risk2', 'rejected')]).verdict).toBe(
      'falseAlarm',
    );
  });

  it('leaves it open when only some were judged, or they disagree', () => {
    expect(old([onRisk('m1-risk1', 'approved')]).verdict).toBeUndefined();
    expect(
      old([onRisk('m1-risk1', 'approved'), onRisk('m1-risk2', 'rejected')]).verdict,
    ).toBeUndefined();
  });

  it('makes up no time, and lets a new judgement on the message win', () => {
    const risks = [onRisk('m1-risk1', 'approved'), onRisk('m1-risk2', 'approved')];
    expect(old(risks).judgedAt).toBeUndefined();
    expect(old([...risks, onMessage(1, 'rejected')]).verdict).toBe('falseAlarm');
  });

  it('does not judge a message by decisions on its entities', () => {
    expect(
      old([{ targetType: 'entity', targetId: 'entity-x', decision: 'approved' }]).verdict,
    ).toBeUndefined();
  });

  it('opens with fields missing from the stored result', () => {
    const snapshot = { cleanIntels: snapshotOf([{ text: '甲' }]).cleanIntels } as ReturnType<
      typeof snapshotOf
    >;
    expect(buildCase({ analysisSnapshot: snapshot, reviewDecisions: [] })).toMatchObject({
      entities: [],
      relations: [],
      counts: { messages: 1, risky: 0, unread: 1 },
    });
  });
});

it('builds an empty case without anything to do', () => {
  const empty = buildCase(caseOf([]));
  expect(empty).toMatchObject({
    messages: [],
    queue: [],
    entities: [],
    counts: { messages: 0, risky: 0, open: 0, unread: 0 },
  });
  expect(firstToDo(empty)).toBeUndefined();
  expect(nextAfter(empty, 1)).toBeUndefined();
});
