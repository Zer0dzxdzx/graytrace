import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { AnalysisCase } from '../../../api/cases';
import { caseOf, onMessage, WITH_FAILED } from '../../../case/fixtures';
import { caseWithout, judgedCase, reviewedOf } from '../shared/fixtures';
import { DrawnMap } from './ReportMap';

const words = () => Array.from(document.querySelectorAll('svg text'), (item) => item.textContent);
const show = (item: AnalysisCase, width = 900, canFold = true) =>
  render(<DrawnMap {...reviewedOf(item)} width={width} canFold={canFold} />);

/** 很多条，单数的都确认过 */
function manyCase(count: number): AnalysisCase {
  const messages = Array.from({ length: count }, (_, i) => ({
    text: `第 ${i + 1} 条`,
    has: [['account', `wx_****n${i + 1}`]] as Array<['account', string]>,
    risks: [{ riskLevel: 'medium' as const }],
  }));
  return caseOf(messages, {
    reviewDecisions: messages.flatMap((_, i) => (i % 2 ? [] : [onMessage(i + 1, 'approved')])),
  });
}

describe('ReportMap', () => {
  it('draws the confirmed messages with what they led to, and greys out the others with the reason', () => {
    show(judgedCase());
    expect(screen.getByRole('img', { name: /关系图/ })).toBeInTheDocument();
    expect(words()).toEqual(
      expect.arrayContaining([
        '材料 1',
        'wx_****abc',
        '内部学习群',
        '引流至',
        '材料 3',
        'wx_****teach31',
        '交易途径',
        '600 元',
        '高危',
      ]),
    );
    expect(words()).toEqual(expect.arrayContaining(['误报', '没看过']));
    // 材料 5 是误报，它的联系方式不画
    expect(words()).not.toContain('联系方式 ****');
  });

  it('says that a message was not analysed, also when a person found something wrong in it', () => {
    const { unmount } = show(caseOf(WITH_FAILED));
    expect(words()).toContain('没分析成');
    unmount();
    show(caseOf(WITH_FAILED, { reviewDecisions: [onMessage(2, 'approved')] }));
    expect(words()).toContain('没分析成');
    expect(words()).not.toContain('没找到账号或群');
  });

  it('does not draw what was taken off the list', () => {
    show(caseWithout('内部学习群'));
    expect(words()).toContain('wx_****abc');
    expect(words()).not.toContain('内部学习群');
    expect(words()).not.toContain('引流至');
  });

  it('draws an account once, under the first confirmed message that has it, and the others point there', () => {
    // 材料 3 和 4 是同一个号，那笔钱只在材料 3 里。材料 3 是误报时，号也要画出来
    const decisions = [onMessage(3, 'rejected'), onMessage(4, 'approved')];
    const { unmount } = show(judgedCase({ reviewDecisions: decisions }));
    expect(words().filter((word) => word === 'wx_****teach31')).toHaveLength(1);
    unmount();

    show(judgedCase({ reviewDecisions: [onMessage(3, 'approved'), onMessage(4, 'approved')] }));
    expect(words().filter((word) => word === 'wx_****teach31')).toHaveLength(1);
    expect(words().join('')).toContain('同一个号，见材料 3');
  });

  it('draws only the confirmed messages of a large batch, and says how many are missing', () => {
    show(manyCase(13));
    expect(words()).toContain('材料 13');
    expect(words()).not.toContain('材料 2');
    expect(screen.getByText('没写进报告的 6 条没有画。')).toBeInTheDocument();
  });

  it('starts folded when it is long, and opens in full', () => {
    show(manyCase(60));
    expect(words()).not.toContain('材料 59');
    fireEvent.click(screen.getByRole('button', { name: '看整张图' }));
    expect(words()).toContain('材料 59');
    fireEvent.click(screen.getByRole('button', { name: '只看开头' }));
    expect(words()).not.toContain('材料 59');
  });

  it('is cut off at the bottom on a phone, where it runs downwards, until it is opened', () => {
    const height = () => Number(document.querySelector('svg')!.getAttribute('height'));
    show(manyCase(60), 340);
    expect(height()).toBeLessThan(900);
    fireEvent.click(screen.getByRole('button', { name: '看整张图' }));
    expect(height()).toBeGreaterThan(2000);
  });

  it('is never folded on paper', () => {
    show(manyCase(60), 656, false);
    expect(words()).toContain('材料 59');
    expect(screen.queryByRole('button')).toBeNull();
  });
});
