import { describe, expect, it } from 'vitest';
import { formatTime } from './time';

describe('formatTime', () => {
  it('writes the local time down to the minute, padded to two digits', () => {
    expect(formatTime(new Date(2026, 4, 1, 9, 5, 59))).toBe('2026-05-01 09:05');
    expect(formatTime(new Date(2026, 10, 21, 17, 0).toISOString())).toBe('2026-11-21 17:00');
  });

  it('gives back what it cannot read', () => {
    expect(formatTime('昨天下午')).toBe('昨天下午');
  });
});
