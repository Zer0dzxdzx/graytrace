import { expect, it } from 'vitest';
import { clueOf } from './clue';

it('says why a message without a finding should be looked at first', () => {
  expect(clueOf('一手纯C源', new Set(['slang']))).toBe('有黑话');
  expect(clueOf('300 元，加 wx_****abc', new Set(['amount', 'account']))).toBe('有钱也有账号');
  expect(clueOf('先交押金再发货', new Set())).toBe('要先给钱');
});

it('has nothing to say about everyday talk', () => {
  expect(clueOf('今天天气不错。', new Set())).toBeUndefined();
  expect(clueOf('买菜花了 30 元', new Set(['amount']))).toBeUndefined();
});
