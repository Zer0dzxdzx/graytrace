import { describe, expect, it } from 'vitest';
import { alignTexts, diffPair, messageTimes, type TextPiece } from './maskDiff';

const changed = (pieces: TextPiece[]) => pieces.filter((piece) => piece.changed).map((piece) => piece.text);
const joined = (pieces: TextPiece[]) => pieces.map((piece) => piece.text).join('');

describe('diffPair', () => {
  it('marks the removed number and the mask that replaced it', () => {
    const pair = diffPair('加微信 13812341234 进群', '加微信 **** 进群');
    expect(changed(pair.raw)).toEqual(['13812341234']);
    expect(changed(pair.clean)).toEqual(['****']);
  });

  it('marks the whole masked link when only part of it was cut', () => {
    const pair = diffPair('访问 https://example.com/**** 。', '访问 https://**** 。');
    expect(changed(pair.raw)).toEqual(['example.com/']);
    expect(changed(pair.clean)).toEqual(['https://****']);
  });

  it('keeps both texts intact and leaves equal texts unmarked', () => {
    const raw = '电话 13812341234，邮箱 a@example.com，再加 QQ 123456';
    const clean = '电话 ****，邮箱 ****，再加 QQ ****';
    const pair = diffPair(raw, clean);
    expect(joined(pair.raw)).toBe(raw);
    expect(joined(pair.clean)).toBe(clean);
    expect(changed(diffPair('没有改动', '没有改动').clean)).toEqual([]);
  });
});

describe('alignTexts', () => {
  it('shows a removed duplicate as removed instead of shifting later rows', () => {
    expect(alignTexts(['老师带单加群', '老师带单加群', '客服回访 13812341234'], ['老师带单加群', '客服回访 ****'])).toEqual([0, null, 1]);
  });

  it('finds the removed one in a large batch', () => {
    const raw = ['老师带单加群', '老师带单加群', ...Array.from({ length: 60 }, (_, i) => `客服回访 ${i} 13812341234`)];
    const clean = ['老师带单加群', ...Array.from({ length: 60 }, (_, i) => `客服回访 ${i} ****`)];
    expect(alignTexts(raw, clean)).toEqual([0, null, ...Array.from({ length: 60 }, (_, i) => i + 1)]);
  });

  it('does not pair a message with a longer original that only contains it', () => {
    const long = '刷单日结，加微信 zhuan8899 找老师带单';
    const short = '加微信 zhuan8899 找老师带单';
    expect(alignTexts([long, long, short], ['刷单日结，加微信 **** 找老师带单', '加微信 **** 找老师带单'])).toEqual([0, null, 1]);
    expect(alignTexts([`${short}，日结`, `${short}，日结`, `${short} `], ['加微信 **** 找老师带单，日结', '加微信 **** 找老师带单 '])).toEqual([0, null, 1]);
  });

  it('keeps a mostly masked message paired with its own original', () => {
    expect(alignTexts(['重复', '重复', '看 https://example.com/a/very/long/path'], ['重复', '看 ****'])).toEqual([0, null, 1]);
  });
});

describe('messageTimes', () => {
  const at = (content: string, createdAt: string) => ({ content, createdAt });

  it('gives each kept message the time of its own original, skipping removed duplicates', () => {
    const input = [at('老师带单加群', '2026-05-21T09:00:00Z'), at('老师带单加群', '2026-05-22T09:00:00Z'), at('客服回访 13812341234', '2026-05-23T09:00:00Z')];
    expect(messageTimes(input, ['老师带单加群', '客服回访 ****'])).toEqual(['2026-05-21T09:00:00.000Z', '2026-05-23T09:00:00.000Z']);
  });

  it('reads timestamps in seconds and in milliseconds', () => {
    expect(messageTimes([at('甲', '1779354000'), at('乙', '1779354000000')], ['甲', '乙'])).toEqual(['2026-05-21T09:00:00.000Z', '2026-05-21T09:00:00.000Z']);
  });

  it('gives no times at all when one message cannot be matched', () => {
    expect(messageTimes([at('甲', '2026-05-21T09:00:00Z')], ['甲', '乙'])).toBeUndefined();
    expect(messageTimes([at('完全不同的一句', '2026-05-21T09:00:00Z')], ['客服回访 ****'])).toBeUndefined();
    expect(messageTimes([], [])).toBeUndefined();
  });
});
