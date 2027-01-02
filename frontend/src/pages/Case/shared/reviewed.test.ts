import { describe, expect, it } from 'vitest';
import { onMessage } from '../../../case/fixtures';
import { judgedCase, onFinding, reviewedOf, secondFinding, snapshotWith } from './fixtures';

const numbers = (item: Parameters<typeof reviewedOf>[0]) =>
  reviewedOf(item).reviewed.confirmed.map(({ n }) => n);

describe('applyDecisions', () => {
  it('keeps the messages confirmed as a whole, the most serious first, and leaves out false alarms and open ones', () => {
    expect(numbers(judgedCase())).toEqual([3, 1]);
    expect(numbers(judgedCase({ reviewDecisions: [onMessage(1, 'approved')] }))).toEqual([1]);
  });

  it('keeps a message the system saw nothing in, once a person added it', () => {
    expect(
      numbers(
        judgedCase({ reviewDecisions: [onMessage(2, 'approved'), onMessage(4, 'rejected')] }),
      ),
    ).toEqual([2]);
  });

  it('reads the decisions of old cases, which were made on findings', () => {
    expect(
      numbers(
        judgedCase({
          reviewDecisions: [
            onFinding(1, 'approved'),
            onFinding(3, 'approved'),
            onFinding(5, 'rejected'),
          ],
        }),
      ),
    ).toEqual([3, 1]);
    // 「改过」说不清算不算风险，要人再判一次
    expect(
      numbers(
        judgedCase({ reviewDecisions: [onFinding(1, 'approved'), onFinding(3, 'corrected')] }),
      ),
    ).toEqual([1]);
  });

  it('leaves out the one finding that was rejected before, when the message has others', () => {
    const analysisSnapshot = snapshotWith();
    analysisSnapshot.riskFindings.push(secondFinding);
    const item = judgedCase({
      analysisSnapshot,
      reviewDecisions: [onFinding(1, 'rejected'), onMessage(1, 'approved')],
    });
    const [message] = reviewedOf(item).reviewed.confirmed;
    expect(message.findings.map(({ id }) => id)).toEqual(['m1-risk2']);
    expect(message.top?.riskType).toBe('tool_trade');
  });

  it('follows the later decision on the message when every finding in it was rejected before', () => {
    const [message] = reviewedOf(
      judgedCase({ reviewDecisions: [onFinding(1, 'rejected'), onMessage(1, 'approved')] }),
    ).reviewed.confirmed;
    expect(message.top?.id).toBe('m1-risk1');
  });

  it('leaves out rejected entities with the relations that end in them, and rejected relations', () => {
    const { reviewed } = reviewedOf(
      judgedCase({
        reviewDecisions: [
          { targetType: 'entity', targetId: 'entity-内部学习群', decision: 'rejected' },
        ],
      }),
    );
    expect(reviewed.entities.map(({ name }) => name)).not.toContain('内部学习群');
    expect(reviewed.relations.map(({ id }) => id)).toEqual(['r2']);
    const old = reviewedOf(
      judgedCase({
        reviewDecisions: [{ targetType: 'relation', targetId: 'r2', decision: 'rejected' }],
      }),
    );
    expect(old.reviewed.relations.map(({ id }) => id)).toEqual(['r1']);
  });
});
