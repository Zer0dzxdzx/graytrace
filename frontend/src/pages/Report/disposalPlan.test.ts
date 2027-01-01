import { describe, expect, it } from 'vitest';
import type { Entity, EvidenceItem, RiskFinding } from '../../../../contracts/generated/types';
import { buildDisposalPlan, groupByAction } from './disposalPlan';

const evidenceItems: EvidenceItem[] = [
  {
    id: 'ev-1',
    sourceIntelId: 'intel-1',
    quoteMasked: '加 wx_****abc 进群看老师带首单',
    evidenceType: 'source_quote',
    createdAt: '2026-06-08T08:00:00Z',
  },
  {
    id: 'ev-2',
    sourceIntelId: 'intel-2',
    quoteMasked: '入口 https://**** 需要复制到浏览器',
    evidenceType: 'source_quote',
    createdAt: '2026-06-08T08:01:00Z',
  },
  {
    id: 'ev-3',
    sourceIntelId: 'intel-3',
    quoteMasked: '新黑话 口子 出现在引流话术里',
    evidenceType: 'source_quote',
    createdAt: '2026-06-08T08:02:00Z',
  },
];

const entities: Entity[] = [
  {
    id: 'entity-account',
    type: 'account',
    valueMasked: 'wx_****abc',
    confidence: 0.92,
    evidenceIds: ['ev-1'],
  },
  {
    id: 'entity-link',
    type: 'link',
    valueMasked: 'https://****',
    confidence: 0.9,
    evidenceIds: ['ev-2'],
  },
  {
    id: 'entity-slang',
    type: 'slang',
    valueMasked: '口子',
    confidence: 0.84,
    evidenceIds: ['ev-3'],
  },
];

const risks: RiskFinding[] = [
  {
    id: 'risk-high',
    riskType: 'fraud_traffic',
    riskLevel: 'high',
    confidence: 0.91,
    evidenceIds: ['ev-1', 'ev-2'],
  },
];

describe('buildDisposalPlan', () => {
  it('creates entity actions only when they are bound to kept risk evidence', () => {
    const plan = buildDisposalPlan({ entities, evidenceItems, riskFindings: risks });

    expect(plan.map((item) => item.action)).toEqual([
      '优先复核高危引流链路',
      '核查并处置关联账号',
      '隔离并监控引流入口',
    ]);
    expect(plan[0]).toMatchObject({
      priority: 'high',
      targetType: 'risk',
      targetId: 'risk-high',
      evidenceIds: ['ev-1', 'ev-2'],
    });
    expect(plan[1]).toMatchObject({
      priority: 'high',
      targetType: 'entity',
      targetId: 'entity-account',
      evidenceIds: ['ev-1'],
    });
    expect(plan[2]).toMatchObject({
      priority: 'medium',
      targetType: 'entity',
      targetId: 'entity-link',
      evidenceIds: ['ev-2'],
    });
  });

  it('leaves slang out, since there is nothing left to do about it', () => {
    const plan = buildDisposalPlan({ entities, evidenceItems, riskFindings: [{ ...risks[0], evidenceIds: ['ev-3'] }] });
    expect(plan.map((item) => item.targetId)).toEqual(['risk-high']);
  });

  it('returns a fallback review action when no actionable signal exists', () => {
    const plan = buildDisposalPlan({
      entities: [],
      evidenceItems,
      riskFindings: [],
    });

    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({
      priority: 'low',
      action: '保留为低风险观察样本',
      evidenceIds: ['ev-1'],
    });
  });

  it('does not generate aggressive entity actions when no risk finding exists', () => {
    const plan = buildDisposalPlan({
      entities: [entities[0]],
      evidenceItems,
      riskFindings: [],
    });

    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({
      priority: 'low',
      action: '保留为低风险观察样本',
      targetType: 'sample',
      evidenceIds: ['ev-1'],
    });
  });

  it('groups targets that share an action without losing or reordering any', () => {
    const plan = buildDisposalPlan({ entities, evidenceItems, riskFindings: risks });
    const groups = groupByAction(plan);

    expect(groups.flat()).toHaveLength(plan.length);
    expect(groups.map((group) => group[0].action)).toEqual([...new Set(plan.map((item) => item.action))]);
    for (const group of groups) expect(new Set(group.map((item) => `${item.priority}${item.reason}`)).size).toBe(1);
  });

  /** 样例里真实出现过的情形：六条结论、七个账号，编号是随机的 */
  function batch(idOf: (name: string) => string) {
    const numbers = [1, 2, 3, 4, 5, 6, 7];
    return {
      cleanIntels: numbers.map((n) => ({ id: `ci-${n}`, rawIntelId: `intel-${n}`, cleanTextMasked: `第 ${n} 条`, redactionStatus: 'redacted' as const, piiFlags: [] })),
      evidenceItems: numbers.map((n) => ({ ...evidenceItems[0], id: `ev-${n}`, sourceIntelId: `intel-${n}` })),
      entities: numbers.map((n) => ({ ...entities[0], id: idOf(`e${n}`), valueMasked: `wx_****${n}`, confidence: n === 7 ? 0.99 : 0.95, evidenceIds: [`ev-${n}`] })),
      riskFindings: numbers.map((n) => ({ ...risks[0], id: idOf(`r${n}`), riskLevel: n === 3 ? 'high' as const : 'medium' as const, confidence: 0.8, evidenceIds: [`ev-${n}`] })),
    };
  }
  const labels = (idOf: (name: string) => string) => buildDisposalPlan(batch(idOf)).map((item) => item.targetLabel);

  it('lists every item, and puts the account linked to the high-risk finding first among accounts', () => {
    const plan = labels((name) => name);
    expect(plan).toHaveLength(14);
    expect(plan[0]).toBe('诈骗引流 / 高危');
    // 高危牵连的账号在前；其余先看置信度，再按材料先后
    expect(plan.slice(1, 8)).toEqual([3, 7, 1, 2, 4, 5, 6].map((n) => `账号：wx_****${n}`));
  });

  it('does not depend on the random ids of the backend', () => {
    const reversed = (name: string) => `${9 - Number(name.slice(1))}-${name}`;
    expect(labels(reversed)).toEqual(labels((name) => name));
  });

  it('keeps low-risk findings as review items without escalating linked entities', () => {
    const plan = buildDisposalPlan({
      entities: [entities[0]],
      evidenceItems,
      riskFindings: [
        {
          id: 'risk-low',
          riskType: 'other',
          riskLevel: 'low',
          confidence: 0.8,
          evidenceIds: ['ev-1'],
        },
      ],
    });

    expect(plan.map((item) => item.action)).toEqual(['复核风险线索并补充证据']);
    expect(plan[0]).toMatchObject({
      priority: 'low',
      targetType: 'risk',
      targetId: 'risk-low',
      evidenceIds: ['ev-1'],
    });
  });
});
