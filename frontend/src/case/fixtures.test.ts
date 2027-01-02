import { expect, it, vi } from 'vitest';
import { closeCase, decideCase, deleteCase, getCase, listCases, renameCase } from '../api/cases';
import { caseOf, FakeCaseServer, onMessage, SAMPLE_MESSAGES } from './fixtures';

function serve(...cases: Parameters<typeof caseOf>[1][]) {
  const server = new FakeCaseServer(...cases.map((rest) => caseOf(SAMPLE_MESSAGES, rest)));
  vi.stubGlobal('fetch', server.fetch);
  return server;
}

it('lists the same numbers as the real server', async () => {
  serve({
    reviewDecisions: [onMessage(3, 'rejected', { reason: 'normal' }), onMessage(2, 'rejected')],
  });
  const {
    items: [item],
    total,
  } = await listCases();
  expect(total).toBe(1);
  expect(item).toMatchObject({
    messageCount: 5,
    suspiciousCount: 3,
    highCount: 1,
    openCount: 2,
    openHighCount: 0,
    unreadCount: 1,
    failedCount: 0,
    missedCount: 0,
    topRisk: { level: 'medium', messageNumber: 1 },
  });
  expect(item).not.toHaveProperty('events');
});

it('deletes, and then does not know the case', async () => {
  serve({});
  await expect(deleteCase('c1')).resolves.toEqual({ deleted: true });
  await expect(getCase('c1')).rejects.toMatchObject({ status: 404, message: '没有这个案件' });
});

it('refuses what the real server refuses', async () => {
  serve({}, { id: 'c2', status: 'closed' });
  await expect(closeCase('c1')).rejects.toMatchObject({
    status: 409,
    message: '还有 3 条风险没判，判完才能结案',
  });
  await expect(
    decideCase('c1', { targetType: 'message', targetId: 'm9', decision: 'approved' }),
  ).rejects.toMatchObject({ status: 422 });
  await expect(
    decideCase('c2', { targetType: 'message', targetId: 'm1', decision: 'approved' }),
  ).rejects.toMatchObject({ status: 409 });
});

it('records the new name', async () => {
  serve({});
  const { events } = await renameCase('c1', '福利群');
  expect(events.at(-1)).toMatchObject({ action: 'renamed', note: '福利群' });
});
