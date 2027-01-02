import { describe, expect, it } from 'vitest';
import type { AnalysisCase, CaseEvent } from '../../../api/cases';
import { buildCase } from '../../../case/buildCase';
import { caseOf, WITH_FAILED } from '../../../case/fixtures';
import { shortTime } from '../../../case/time';
import { judgedCase, onFinding } from './fixtures';
import { caseRecords } from './records';

const at = '2026-06-01T09:00:00Z';
const event = (
  seq: number,
  action: CaseEvent['action'],
  more: Partial<CaseEvent> = {},
): CaseEvent => ({ seq, at, action, ...more });
const onMessage = (n: number, decision: CaseEvent['decision'], more: Partial<CaseEvent> = {}) => ({
  targetType: 'message' as const,
  targetId: `m${n}`,
  decision,
  ...more,
});

const recordsOf = (events: CaseEvent[], rest: Partial<AnalysisCase> = {}) => {
  const item = judgedCase({ reviewDecisions: [], ...rest });
  return caseRecords(buildCase(item), item.reviewDecisions, events);
};

describe('caseRecords', () => {
  it('tells every step in order: what it was, what it became, when, and why', () => {
    const { lines } = recordsOf([
      event(1, 'created'),
      event(2, 'decided', onMessage(3, 'approved')),
      event(3, 'decided', onMessage(3, 'rejected', { reason: 'evidence', note: '看过原文' })),
      event(4, 'withdrawn', onMessage(3, undefined)),
      event(5, 'decided', onMessage(2, 'approved')),
      event(6, 'decided', onMessage(4, 'rejected')),
      event(7, 'decided', {
        targetType: 'entity',
        targetId: 'entity-wx_****abc',
        decision: 'rejected',
      }),
      event(8, 'withdrawn', { targetType: 'entity', targetId: 'entity-wx_****abc' }),
      event(9, 'renamed', { note: '三月学习群' }),
      event(10, 'closed'),
      event(11, 'reopened'),
    ]);
    expect(lines.map(({ text }) => text)).toEqual([
      '新建案件',
      '材料 3：待确认，改为确认风险',
      '材料 3：确认风险，改为误报',
      '材料 3：误报，改为待确认',
      '材料 2：没看过，改为有问题（人工补上）',
      '材料 4：没看过，改为看过，没问题',
      '清单里去掉 wx_****abc',
      'wx_****abc 放回清单',
      '改名为「三月学习群」',
      '结案',
      '重新打开',
    ]);
    expect(shortTime(lines[2].at)).toBe(shortTime(at));
    expect(lines[2].more).toEqual(['证据不够', '看过原文']);
  });

  it('lists decisions from before the log separately, and starts from them when one is changed later', () => {
    const reviewDecisions = [
      onFinding(1, 'approved', { createdAt: at }),
      onFinding(3, 'rejected', { createdAt: at, note: '客服号' }),
      {
        targetType: 'relation' as const,
        targetId: 'r1',
        decision: 'rejected' as const,
        createdAt: at,
      },
      {
        targetType: 'entity' as const,
        targetId: 'gone',
        decision: 'corrected' as const,
        createdAt: at,
      },
    ];
    const { lines, older } = recordsOf([event(1, 'decided', onMessage(3, 'approved'))], {
      reviewDecisions,
    });
    expect(lines.map(({ text }) => text)).toEqual(['材料 3：误报，改为确认风险']);
    expect(older).toEqual([
      '材料 1 的诈骗引流：通过',
      '材料 3 的诈骗引流：驳回，客服号',
      'wx_****abc 引流至 内部学习群：驳回',
      'gone：改过',
    ]);
  });

  it('says that a message a person judged was not analysed before', () => {
    const view = buildCase(caseOf(WITH_FAILED));
    const { lines } = caseRecords(view, [], [event(1, 'decided', onMessage(2, 'rejected'))]);
    expect(lines.map(({ text }) => text)).toEqual(['材料 2：没分析成，改为看过，没问题']);
  });

  it('does not take a decision that is still being saved for an old one', () => {
    expect(
      recordsOf([], {
        reviewDecisions: [{ targetType: 'message', targetId: 'm1', decision: 'approved' }],
      }).older,
    ).toEqual([]);
  });
});
