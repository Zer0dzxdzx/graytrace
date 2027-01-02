import { describe, expect, it } from 'vitest';
import { entityWidth, fitText, NAME_MAX, NAME_SIZE } from './text';

describe('fitText', () => {
  const shown = (name: string) => fitText(name, NAME_SIZE, NAME_MAX);

  it('leaves an account of fourteen characters whole', () => {
    expect(shown('wx_****teach31')).toBe('wx_****teach31');
    expect(shown('tg_****chain55')).toBe('tg_****chain55');
  });

  it('shortens a longer one in the middle, so that the last characters can still be compared', () => {
    expect(shown('wx_****longaccountname2027')).toMatch(/^wx_\*{4}.*…2027$/);
    expect(shown('新年福利内部学习交流第十二群')).toMatch(/^新年.*…第十二群$/);
  });
});

it('keeps room for the high risk tag next to the small words', () => {
  expect(entityWidth({ name: '某个群', beside: '没写名字' })).toBeGreaterThan(100);
  expect(entityWidth({ name: 'wx_****longaccountname2027', beside: '账号' })).toBe(NAME_MAX);
});
