import { describe, expect, it } from 'vitest';
import type { EntityType } from '../../../../../contracts/generated/types';
import { buildCase } from '../../../case/buildCase';
import { caseOf, snapshotOf } from '../../../case/fixtures';
import { marksOf } from './marks';

/** 一条材料里认出了这些，原话里标出来的是哪几段 */
function marked(text: string, ...has: Array<[EntityType, string]>): string[] {
  const view = buildCase(caseOf([{ text, has }]));
  return marksOf(text, view.messages[0], view).map(({ start, end }) => text.slice(start, end));
}

describe('marksOf', () => {
  it('marks every occurrence of the same words', () => {
    expect(marked('加 wx_****abc，满了还是加 wx_****abc。', ['account', 'wx_****abc'])).toEqual([
      'wx_****abc',
      'wx_****abc',
    ]);
  });

  it('finds a code at its own place, not inside a longer one', () => {
    expect(
      marked(
        '先找 wx_****kfmt2，再找 ****kfmt，最后 wx_****kfmt',
        ['contact', '****kfmt'],
        ['account', 'wx_****kfmt'],
      ),
    ).toEqual(['****kfmt', 'wx_****kfmt']);
  });

  it('finds the same number when it is written in another way', () => {
    expect(marked('老客服满了，加 wx_****fqhb 领资料', ['contact', '微信 ****fqhb'])).toEqual([
      'wx_****fqhb',
    ]);
    expect(marked('老客服满了，加 wx_****fqhbk 领资料', ['contact', '微信 ****fqhb'])).toEqual([]);
  });

  it('does not take the stars of another number for a fully masked one', () => {
    expect(
      marked('先联系 **** 领资料，客服 wx_****，链接 https://****，备用 ****kfmt', [
        'contact',
        '****',
      ]),
    ).toEqual(['****']);
  });

  it('joins what overlaps and keeps the order of the text', () => {
    expect(
      marked('进内部学习群领资料', ['group', '学习群'], ['slang', '内部学习'], ['slang', '资料']),
    ).toEqual(['内部学习群', '资料']);
  });

  it('finds an amount that is written without the space', () => {
    expect(
      marked('流水 80000元，押金 200 元', ['amount', '80000 元'], ['amount', '200 元']),
    ).toEqual(['80000元', '200 元']);
  });

  it('marks the words that were read as another platform', () => {
    expect(marked('这里不方便，换个平台聊', ['platform', '外部平台'])).toEqual(['换个平台聊']);
  });

  it('marks the words the finding was decided on, next to the recognised ones', () => {
    const text = '押金 200 元，做完当天返260 元，加 wx_****abc';
    const view = buildCase(
      caseOf([
        {
          text,
          has: [['account', 'wx_****abc']],
          risks: [{ riskLevel: 'medium', quotesMasked: ['押金 200 元', '当天返'] }],
        },
      ]),
    );

    expect(
      marksOf(text, view.messages[0], view).map(({ start, end }) => text.slice(start, end)),
    ).toEqual(['押金 200 元', '当天返', 'wx_****abc']);
  });

  it('marks nothing for something that is not in the text', () => {
    expect(marked('今天天气不错', ['account', 'wx_****abc'])).toEqual([]);
  });

  describe('when nothing was recognised', () => {
    const quoting = (text: string, quote: string) => {
      const snapshot = snapshotOf([{ text, risks: [{ riskLevel: 'medium' }] }, { text: quote }]);
      snapshot.evidenceItems[0].quoteMasked = quote;
      const view = buildCase(caseOf([], { analysisSnapshot: snapshot }));
      return marksOf(text, view.messages[0], view).map(({ start, end }) => text.slice(start, end));
    };

    it('marks the sentence the finding cites', () => {
      expect(quoting('大家好。每单返三成，日结。', '每单返三成')).toEqual(['每单返三成']);
    });

    it('does not mark the whole message', () => {
      expect(quoting('每单返三成，日结。', '每单返三成，日结。')).toEqual([]);
    });
  });
});
