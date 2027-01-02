import { describe, expect, it } from 'vitest';
import type { AnalysisCase } from '../../../api/cases';
import { caseOf, onMessage, snapshotOf } from '../../../case/fixtures';
import { buildDisposalPlan, needsOriginal, numbersOf, toCheck } from './disposalPlan';
import { judgedCase, reviewedOf } from './fixtures';

const REJECT_ABC = {
  targetType: 'entity',
  targetId: 'entity-wx_****abc',
  decision: 'rejected',
} as const;

function planOf(item: AnalysisCase) {
  const { view, reviewed } = reviewedOf(item);
  return buildDisposalPlan(view, reviewed);
}
const said = (item: AnalysisCase) =>
  planOf(item).map(({ message, targets }): [number, string[]] => [
    message.n,
    targets.map(({ entity, action }) => `${action}：${entity.name}`),
  ]);

/** 七条材料各有一个号，只有材料 3 是高危。编号是后端随机给的 */
function batch(idOf: (name: string) => string): AnalysisCase {
  const numbers = [1, 2, 3, 4, 5, 6, 7];
  const snapshot = snapshotOf(
    numbers.map((n) => ({
      text: `加 wx_****a${n}。`,
      has: [['account', `wx_****a${n}`]],
      risks: [{ riskLevel: n === 3 ? 'high' : 'medium' }],
    })),
  );
  snapshot.entities.forEach((entity) => {
    entity.id = idOf(entity.id);
  });
  snapshot.riskFindings.forEach((finding) => {
    finding.id = idOf(finding.id);
  });
  return caseOf([], {
    analysisSnapshot: snapshot,
    reviewDecisions: numbers.map((n) => onMessage(n, 'approved')),
  });
}

describe('buildDisposalPlan', () => {
  it('lists the objects of confirmed messages only, accounts before groups, and says what to do about each', () => {
    expect(said(judgedCase())).toEqual([
      [3, ['查收款方式：wx_****teach31']],
      [1, ['查账号：wx_****abc', '查群：内部学习群']],
    ]);
  });

  it('lists nothing while nothing is confirmed', () => {
    expect(planOf(judgedCase({ reviewDecisions: [] }))).toEqual([]);
  });

  it('leaves slang and amounts out, since there is nothing to look up', () => {
    const names = planOf(judgedCase()).flatMap(({ targets, unclear }) =>
      [...targets, ...unclear].map(({ entity }) => entity.type),
    );
    expect(names).not.toContain('amount');
    const item = caseOf(
      [{ text: '口子', has: [['slang', '口子']], risks: [{ riskLevel: 'high' }] }],
      { reviewDecisions: [onMessage(1, 'approved')] },
    );
    expect(said(item)).toEqual([[1, []]]);
  });

  it('puts the most serious message first and keeps the others in the order they came', () => {
    const plan = said(batch((id) => id));
    expect(plan.map(([n]) => n)).toEqual([3, 1, 2, 4, 5, 6, 7]);
    expect(plan.flatMap(([, targets]) => targets)).toHaveLength(7);
  });

  it('does not depend on the random ids of the backend', () => {
    const reversed = (id: string) => [...id].reverse().join('');
    expect(said(batch(reversed))).toEqual(said(batch((id) => id)));
  });

  it('never makes a target of a group without a name, or of a number or link that is only asterisks', () => {
    const has: Array<['group' | 'contact' | 'link', string]> = [
      ['group', '群内'],
      ['group', '加群'],
      ['group', '群文件'],
      ['contact', '****'],
      ['link', 'https://****'],
      ['link', 'https://promo.example/****'],
      ['contact', '****kfmt'],
    ];
    const plan = planOf(
      caseOf([{ text: '一条', has, risks: [{ riskLevel: 'medium' }] }], {
        reviewDecisions: [onMessage(1, 'approved')],
      }),
    );
    expect(plan[0].targets.map(({ entity }) => entity.valueMasked)).toEqual([
      '****kfmt',
      'https://promo.example/****',
    ]);
    expect(needsOriginal(plan).map(({ entity, why }) => `${entity.valueMasked} ${why}`)).toEqual([
      '**** 号码整个打了码，认不出是哪个',
      '群内 原话只写了「群内」，没说是哪个群',
      '加群 原话只写了「加群」，没说是哪个群',
      '群文件 原话只写了「群文件」，没说是哪个群',
      'https://**** 网址整个打了码，认不出是哪个',
    ]);
  });

  it('keeps a removed object in its place so that it can be put back, and leaves it out of the exports', () => {
    const plan = planOf(
      judgedCase({ reviewDecisions: [...judgedCase().reviewDecisions, REJECT_ABC] }),
    );
    expect(plan[1].targets.map(({ entity }) => [entity.name, entity.isRemoved])).toEqual([
      ['wx_****abc', true],
      ['内部学习群', false],
    ]);
    expect(toCheck(plan).map(({ entity }) => entity.name)).toEqual([
      'wx_****teach31',
      '内部学习群',
    ]);
  });

  it('says where else the same object appears, and writes it once in the report with every confirmed message', () => {
    const shared = ['account', 'wx_****same'] as const;
    const messages = [1, 2, 3].map((n) => ({
      text: `第 ${n} 条 wx_****same`,
      has: [[...shared] as [(typeof shared)[0], string]],
      risks: [{ riskLevel: 'medium' as const }],
    }));
    const plan = planOf(
      caseOf(messages, { reviewDecisions: [onMessage(1, 'approved'), onMessage(2, 'approved')] }),
    );
    expect(plan[0].targets[0].alsoIn).toEqual([2, 3]);
    expect(toCheck(plan).map(({ messages }) => numbersOf(messages))).toEqual(['材料 1、2']);
  });
});
