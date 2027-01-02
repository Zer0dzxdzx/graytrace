import { expect, it } from 'vitest';
import { tidy } from './tidy';

it('takes away the space that masking left before a comma or a stop', () => {
  expect(tidy('看 https://****kfmt 。再加 wx_****abc ，谢谢 你')).toBe(
    '看 https://****kfmt。再加 wx_****abc，谢谢 你',
  );
});

it('keeps the number and the unit of an amount on one line, and leaves other spaces alone', () => {
  expect(tidy('总流水 80000 元，返 5 万元')).toBe('总流水 80000\u00a0元，返 5\u00a0万元');
  expect(tidy('四步共 50 毫秒。')).toBe('四步共 50\u00a0毫秒。');
  expect(tidy('材料 3 引流 299元')).toBe('材料 3 引流 299元');
});
