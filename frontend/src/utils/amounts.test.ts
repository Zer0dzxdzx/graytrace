import { expect, it } from 'vitest';
import { keepAmounts } from './amounts';

it('keeps the number and the unit of an amount on one line, and leaves other spaces alone', () => {
  expect(keepAmounts('总流水 80000 元，返 5 万元')).toBe('总流水 80000\u00a0元，返 5\u00a0万元');
  expect(keepAmounts('材料 3 引流 299元')).toBe('材料 3 引流 299元');
});
