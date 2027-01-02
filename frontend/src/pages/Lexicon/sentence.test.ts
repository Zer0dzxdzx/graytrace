import { expect, it } from 'vitest';
import { preview, sentence } from './sentence';

const LONG = '一二三四五六七八九十'.repeat(3);

it('leaves a whole sentence alone', () => {
  expect(sentence('先领首单礼，做完再提。', '首单礼')).toBe('先领首单礼，做完再提。');
  expect(sentence('Ask for VIP.', 'VIP')).toBe('Ask for VIP.');
});

it('puts one ellipsis where the server cut the sentence, even when the clip brings its own', () => {
  expect(sentence(`${LONG}首单礼${LONG}`, '首单礼')).toBe(`…${LONG}首单礼${LONG}…`);
  expect(sentence(`${LONG}首单礼，做完再提。`, '首单礼')).toBe(`…${LONG}首单礼，做完再提。`);
  expect(sentence('...先做一轮压力测试......', '压力测试')).toBe('…先做一轮压力测试…');
  expect(sentence('……先做一轮压力测试', '压力测试')).toBe('…先做一轮压力测试');
});

it('starts the one-line preview close to the word', () => {
  expect(preview('先领首单礼，做完再提。', '首单礼')).toBe('先领首单礼，做完再提。');
  expect(preview(`${LONG}首单礼，做完再提。`, '首单礼')).toBe(
    '…三四五六七八九十首单礼，做完再提。',
  );
});
