import { expect, it } from 'vitest';
import { isoTime } from './time';

it('reads written times and timestamps in seconds or milliseconds', () => {
  const same = '2026-05-21T09:00:00.000Z';
  expect(isoTime('2026-05-21T17:00:00+08:00')).toBe(same);
  expect(isoTime('1779354000')).toBe(same);
  expect(isoTime('1779354000000')).toBe(same);
});

it('gives nothing for something that is not a time', () => {
  expect(isoTime('昨天下午')).toBeNull();
});
