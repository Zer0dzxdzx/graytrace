import { expect, test } from 'vitest';
import { entityName } from './entities';

test('names an entity by its type when masking left nothing but asterisks', () => {
  expect(entityName({ type: 'link', valueMasked: '****' })).toBe('链接 ****');
  expect(entityName({ type: 'account', valueMasked: 'wx_****abc' })).toBe('wx_****abc');
  expect(entityName({ type: 'link', valueMasked: 'https://****' })).toBe('https://****');
});
