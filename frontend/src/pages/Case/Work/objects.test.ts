import { describe, expect, it } from 'vitest';
import type { Relation } from '../../../../../contracts/generated/types';
import { buildCase } from '../../../case/buildCase';
import { caseOf, snapshotOf } from '../../../case/fixtures';
import { daysOf, filterObjects, objectRows, objectTabs, type ObjectFilter } from './objects';

const linked = (from: string, to: string, evidence: string): Relation => ({
  id: `${from}-${to}`,
  sourceEntityId: `entity-${from}`,
  targetEntityId: `entity-${to}`,
  relationType: 'lures_to',
  confidence: 0.8,
  evidenceIds: [evidence],
});

function sampleView() {
  const snapshot = snapshotOf([
    {
      text: '加 wx_****abc 进福利群',
      has: [
        ['account', 'wx_****abc'],
        ['group', '福利群'],
      ],
      risks: [{ riskLevel: 'medium' }],
    },
    {
      text: '先联系 ****，进群',
      has: [
        ['contact', '****'],
        ['group', '进群'],
        ['amount', '200 元'],
      ],
    },
    {
      text: '老师 wx_****teach 在福利群',
      has: [
        ['slang', '老师带'],
        ['account', 'wx_****teach'],
        ['group', '福利群'],
      ],
      risks: [{ riskLevel: 'high' }],
    },
  ]);
  return buildCase(
    caseOf([], {
      analysisSnapshot: {
        ...snapshot,
        relations: [linked('wx_****abc', '福利群', 'ev1'), linked('wx_****teach', '福利群', 'ev3')],
        messageTimes: ['2026-05-21T04:00:00Z', null, '2026-05-23T04:00:00Z'],
      },
      reviewDecisions: [
        { targetType: 'entity', targetId: 'entity-wx_****abc', decision: 'rejected' },
      ],
    }),
  );
}

const view = sampleView();
const rows = objectRows(view);
const row = (name: string) => rows.find((item) => item.name === name)!;
const shown = (filter: Partial<ObjectFilter>) =>
  filterObjects(rows, { query: '', kind: 'all', from: '', to: '', ...filter }, view).map(
    ({ name }) => name,
  );

describe('objectRows', () => {
  it('puts high risk first, and among it what can be looked up', () => {
    expect(rows.map(({ name }) => name)).toEqual([
      '福利群',
      'wx_****teach',
      '老师带',
      'wx_****abc',
      '联系方式 ****',
      '某个群',
      '200 元',
    ]);
    expect(rows.map(({ isHigh }) => isHigh)).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
  });

  it('says what each one is connected to, and in which messages it was seen', () => {
    expect(row('福利群')).toMatchObject({
      linked: ['wx_****abc', 'wx_****teach'],
      messages: [1, 3],
    });
    expect(row('wx_****abc')).toMatchObject({ linked: ['福利群'], messages: [1], isRemoved: true });
    expect(row('200 元').linked).toEqual([]);
  });

  it('makes one row of what was recognised twice, unless only stars are left of it', () => {
    const twice = snapshotOf([
      {
        text: 'a',
        has: [
          ['account', 'wx_****abc'],
          ['contact', '****'],
        ],
      },
      { text: 'b' },
    ]);
    const again = twice.entities.map((entity) => ({
      ...entity,
      id: `${entity.id}-2`,
      evidenceIds: ['ev2'],
    }));
    const merged = objectRows(
      buildCase(
        caseOf([], { analysisSnapshot: { ...twice, entities: [...twice.entities, ...again] } }),
      ),
    );
    expect(merged.map(({ name, messages }) => [name, messages])).toEqual([
      ['wx_****abc', [1, 2]],
      ['联系方式 ****', [1]],
      ['联系方式 ****', [2]],
    ]);
  });
});

describe('filterObjects', () => {
  it('filters by type, by name and by what has no line', () => {
    expect(shown({ kind: 'group' })).toEqual(['福利群', '某个群']);
    expect(shown({ kind: 'loose' })).toEqual(['老师带', '联系方式 ****', '某个群', '200 元']);
    expect(shown({ query: 'TEACH' })).toEqual(['wx_****teach']);
    expect(shown({ query: '金额' })).toEqual(['200 元']);
  });

  it('includes the whole of both days, and either day can be left open', () => {
    expect(shown({ from: '2026-05-21', to: '2026-05-21' })).toEqual(['福利群', 'wx_****abc']);
    expect(shown({ from: '2026-05-22' })).toEqual(['福利群', 'wx_****teach', '老师带']);
    expect(shown({ to: '2026-05-20' })).toEqual([]);
  });
});

describe('objectTabs', () => {
  it('offers only the types of this case, with their counts', () => {
    expect(objectTabs(rows).map(({ label, count }) => `${label} ${count}`)).toEqual([
      '全部 7',
      '群组 2',
      '账号 2',
      '黑话 1',
      '联系方式 1',
      '金额 1',
      '没有连线 4',
    ]);
  });
});

describe('daysOf', () => {
  it('says which days the messages cover, and nothing when the times are unknown', () => {
    expect(daysOf(view)).toEqual({ first: '2026-05-21', last: '2026-05-23' });
    expect(daysOf(buildCase(caseOf()))).toBeNull();
  });
});
