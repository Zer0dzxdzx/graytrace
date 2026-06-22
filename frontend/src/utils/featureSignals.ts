import type { Entity } from '../../../contracts/generated/types';

export type FeatureSignalKey = 'script_fingerprint' | 'account_pattern' | 'link_pattern';

export type FeatureSignal = {
  key: FeatureSignalKey;
  label: string;
  color: string;
  description: string;
};

const FEATURE_SIGNAL_BY_ENTITY_TYPE: Partial<Record<Entity['type'], FeatureSignal>> = {
  slang: {
    key: 'script_fingerprint',
    label: '话术指纹',
    color: 'orange',
    description: '黑话、固定话术或变体表达（标识特征覆盖·话术指纹），可用于识别相似引流脚本。',
  },
  account: {
    key: 'account_pattern',
    label: '账号模式',
    color: 'blue',
    description: '账号前缀/格式特征（标识特征覆盖·账号模式，如 wx_/tg_/6228...），可用于识别复用资产。',
  },
  contact: {
    key: 'account_pattern',
    label: '账号模式',
    color: 'blue',
    description: '联系方式或账号格式特征（标识特征覆盖·账号模式），可用于识别复用资产。',
  },
  link: {
    key: 'link_pattern',
    label: '链接模式',
    color: 'purple',
    description: '引流页、跳转链路或相似域名结构（标识特征覆盖·链接模式），可用于识别同源投放。',
  },
};

export function getFeatureSignal(entity: Entity): FeatureSignal | null {
  return FEATURE_SIGNAL_BY_ENTITY_TYPE[entity.type] ?? null;
}

export function summarizeFeatureSignals(entities: Entity[]): Array<{ label: string; count: number }> {
  const counts = new Map<string, number>();
  for (const entity of entities) {
    const signal = getFeatureSignal(entity);
    if (!signal) continue;
    counts.set(signal.label, (counts.get(signal.label) ?? 0) + 1);
  }
  return Array.from(counts.entries()).map(([label, count]) => ({ label, count }));
}
