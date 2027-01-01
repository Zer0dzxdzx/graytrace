import { describe, expect, it } from 'vitest';
import type { Entity } from '../../../contracts/generated/types';
import { getFeatureSignal } from './featureSignals';

const signal = (type: Entity['type'], valueMasked: string) =>
  getFeatureSignal({ id: 'e-1', type, valueMasked, confidence: 0.9, evidenceIds: ['ev-1'] });

describe('getFeatureSignal', () => {
  it('says in one sentence why an account, a phrase or a link is worth watching', () => {
    expect(signal('account', 'wx_****2026')).toBe('同一个账号在别的材料里再出现，多半是同一伙人在用。');
    expect(signal('contact', '138****1234')).toBe(signal('account', 'wx_****2026'));
    expect(signal('slang', '老师带')).toBe('同样的说法在别的材料里再出现，可能是同一套话术。');
    expect(signal('link', 'example.com/<hash>')).toBe('同一个链接在别的材料里再出现，可能是同一批投放。');
  });

  it.each([['contact', '****'], ['account', '微信 ****'], ['account', 'QQ：****'], ['account', 'wx_****'], ['link', '****'], ['link', 'https://****']] as const)('has none for a fully masked %s %s', (type, value) => {
    expect(signal(type, value)).toBeNull();
  });

  it.each([['platform', 'Telegram'], ['tool', '专用 App'], ['amount', '299元'], ['group', '体验群']] as const)('has none for a %s', (type, value) => {
    expect(signal(type, value)).toBeNull();
  });
});
