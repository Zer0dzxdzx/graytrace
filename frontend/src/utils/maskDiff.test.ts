import { describe, expect, it } from 'vitest';
import { hiddenParts, type TextPiece } from './maskDiff';

const changed = (pieces: TextPiece[]) =>
  pieces.filter((piece) => piece.changed).map((piece) => piece.text);
const joined = (pieces: TextPiece[]) => pieces.map((piece) => piece.text).join('');

describe('hiddenParts', () => {
  const hidden = (raw: string, clean: string) => changed(hiddenParts(raw, clean));

  it('marks exactly what was covered, also when a code stands behind the stars', () => {
    expect(
      hidden('加 wx_demo1234 进群，电话 13800001234。', '加 wx_****kfmt 进群，电话 ****shsk。'),
    ).toEqual(['demo1234', '13800001234']);
  });

  it('keeps the text as it was', () => {
    const raw = '  加微信 demo_helper 进群 ';
    expect(joined(hiddenParts(raw, '加微信 ****kfmt 进群'))).toBe(raw);
  });

  it('does not count stars that were there before', () => {
    expect(hidden('访问 https://example.com/**** 。', '访问 https://**** 。')).toEqual([
      'example.com/',
    ]);
    expect(hidden('联系 **** 领资料', '联系 **** 领资料')).toEqual([]);
  });

  it('marks nothing when the two texts are not the same message', () => {
    expect(hiddenParts('今天天气不错', '加 wx_****kfmt')).toEqual([
      { text: '今天天气不错', changed: false },
    ]);
  });
});
