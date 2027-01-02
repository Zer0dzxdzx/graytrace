import { expect, it } from 'vitest';
import { visibleText } from './visible';

it('takes out characters nobody can see, wherever they hide', () => {
  expect(visibleText('加\u200b微信 wx_\u2060de\ufe0fmo\u200d7788\u202c')).toBe(
    '加微信 wx_demo7788',
  );
});

it('keeps emoji and line breaks whole', () => {
  const text = '👨\u200d👩\u200d👧 加我❤\ufe0f\n1\ufe0f\u20e3 先看说明\t好';
  expect(visibleText(text)).toBe(text);
});
