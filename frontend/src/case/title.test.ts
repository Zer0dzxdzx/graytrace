import { expect, it } from 'vitest';
import { snapshotOf, WITH_FAILED } from './fixtures';
import { caseTitle, fitTitle } from './title';

const NOW = new Date(2027, 0, 2, 9, 5);

it('names a case after its most serious risk when every type is equally common, and the first group that has a name', () => {
  const snapshot = snapshotOf([
    {
      text: '一',
      has: [
        ['group', '进群'],
        ['group', '****'],
      ],
      risks: [{ riskLevel: 'medium', riskType: 'job_scam' }],
    },
    {
      text: '二',
      has: [
        ['group', '内部学习群'],
        ['group', '福利群'],
      ],
      risks: [{ riskLevel: 'high' }],
    },
  ]);
  expect(caseTitle(snapshot, NOW)).toBe('诈骗引流，内部学习群');
});

it('names a case after what most of its messages are about, not after one serious message', () => {
  const job = { riskLevel: 'medium', riskType: 'job_scam' } as const;
  const snapshot = snapshotOf([
    {
      text: '一',
      has: [['group', '接单群']],
      risks: [{ riskLevel: 'high', riskType: 'cheating' }],
    },
    { text: '二', risks: [job] },
    { text: '三', risks: [job] },
  ]);
  expect(caseTitle(snapshot, NOW)).toBe('兼职刷单，接单群');
});

it.each(['群内', '微信群', 'QQ群', '加群'])(
  'uses the date when all it knows is that there is a group: %s',
  (group) => {
    expect(
      caseTitle(
        snapshotOf([
          {
            text: '一',
            has: [['group', group]],
            risks: [{ riskLevel: 'low', riskType: 'cheating' }],
          },
        ]),
        NOW,
      ),
    ).toBe('刷量作弊，1 月 2 日 09:05');
  },
);

it('says so when nothing was found', () => {
  expect(caseTitle(snapshotOf([{ text: '一' }]), NOW)).toBe('系统没发现风险，1 月 2 日 09:05');
});

it('does not say nothing was found when a message was not analysed', () => {
  expect(caseTitle(snapshotOf(WITH_FAILED.slice(0, 2)), NOW)).toBe(
    '有 1 条没分析成，1 月 2 日 09:05',
  );
});

it('stays within what the server accepts', () => {
  expect(
    caseTitle(snapshotOf([{ text: '一', has: [['group', '群'.repeat(200)]] }]), NOW),
  ).toHaveLength(120);
});

it('cuts between whole characters, never through an emoji', () => {
  expect(fitTitle(`  ${'群'.repeat(119)}😀😀 `)).toBe(`${'群'.repeat(119)}😀`);
});
