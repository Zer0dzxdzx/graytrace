import { describe, expect, it } from 'vitest';
import type { Entity } from '../../../contracts/generated/types';
import { getFeatureSignal, summarizeFeatureSignals } from './featureSignals';

const entity = (type: Entity['type'], valueMasked: string): Entity => ({
  id: `${type}-${valueMasked}`,
  type,
  valueMasked,
  confidence: 0.9,
  evidenceIds: ['ev-1'],
});

describe('featureSignals', () => {
  it('maps slang to script fingerprint', () => {
    expect(getFeatureSignal(entity('slang', '老师带'))).toEqual({
      key: 'script_fingerprint',
      label: '话术指纹',
      color: 'orange',
      description: '黑话、固定话术或变体表达（标识特征覆盖·话术指纹），可用于识别相似引流脚本。',
    });
  });

  it('maps account and contact to account pattern', () => {
    expect(getFeatureSignal(entity('account', 'wx_****2026'))?.label).toBe('账号模式');
    expect(getFeatureSignal(entity('contact', '****'))?.label).toBe('账号模式');
  });

  it('maps links to link pattern', () => {
    expect(getFeatureSignal(entity('link', 'example.com/<hash>'))?.label).toBe('链接模式');
  });

  it('returns null for platform, tool, amount, and group entities', () => {
    expect(getFeatureSignal(entity('platform', 'Telegram'))).toBeNull();
    expect(getFeatureSignal(entity('tool', '专用 App'))).toBeNull();
    expect(getFeatureSignal(entity('amount', '299元'))).toBeNull();
    expect(getFeatureSignal(entity('group', '体验群'))).toBeNull();
  });

  it('summarizes feature signal counts by label', () => {
    expect(summarizeFeatureSignals([
      entity('slang', '老师带'),
      entity('slang', '首单体验'),
      entity('account', 'wx_****2026'),
      entity('platform', 'Telegram'),
    ])).toEqual([
      { label: '话术指纹', count: 2 },
      { label: '账号模式', count: 1 },
    ]);
  });
});
