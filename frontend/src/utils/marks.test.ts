import { expect, it } from 'vitest';
import { markText } from './marks';

const marked = (text: string, words: string[]) =>
  markText(text, words)
    .filter((piece) => piece.marked)
    .map((piece) => piece.text);

it('marks every occurrence, merges overlaps and ignores phrases that are not there', () => {
  expect(marked('加群，进群', ['群'])).toEqual(['群', '群']);
  expect(marked('公开区不方便细讲', ['公开区不方便', '不方便细讲'])).toEqual(['公开区不方便细讲']);
  expect(marked('公开区', ['', '没有'])).toEqual([]);
  expect(
    markText('先加微信', ['加'])
      .map((piece) => piece.text)
      .join(''),
  ).toBe('先加微信');
});
