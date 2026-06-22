import type { EntityType, RelationType } from '../../../../contracts/generated/types';

export const ENTITY_COLORS: Record<EntityType, string> = {
  account: '#1677ff',
  group: '#13c2c2',
  link: '#722ed1',
  platform: '#52c41a',
  tool: '#f5222d',
  amount: '#eb2f96',
  slang: '#fa8c16',
  contact: '#2f54eb',
};

export const ENTITY_SHAPES: Record<EntityType, string> = {
  account: 'circle',
  group: 'rect',
  link: 'hexagon',
  platform: 'rect',
  tool: 'diamond',
  amount: 'diamond',
  slang: 'diamond',
  contact: 'circle',
};

export const EDGE_STYLES: Record<
  RelationType,
  { stroke: string; lineWidth: number; lineDash?: number[]; endArrow?: boolean }
> = {
  lures_to: { stroke: '#f5222d', lineWidth: 2, endArrow: true },
  uses_tool: { stroke: '#722ed1', lineWidth: 1.5 },
  transacts_via: { stroke: '#fa8c16', lineWidth: 2, endArrow: true },
  on_platform: { stroke: '#1677ff', lineWidth: 1, lineDash: [5, 5] },
  same_operator: { stroke: '#8c8c8c', lineWidth: 1, lineDash: [5, 5] },
};

export const RELATION_LABELS: Record<RelationType, string> = {
  lures_to: '引流至',
  uses_tool: '使用工具',
  on_platform: '所在平台',
  same_operator: '同主体',
  transacts_via: '交易途径',
};

export const ENTITY_TYPE_LABELS: Record<EntityType, string> = {
  account: '账号',
  group: '群组',
  link: '链接',
  platform: '平台',
  tool: '工具',
  amount: '金额',
  slang: '黑话',
  contact: '联系方式',
};

export const LARGE_GRAPH_THRESHOLD = 50;

export const BASE_NODE_SIZE = 32;
export const NODE_SPACING = 20;

/** d3-force layout — collision detection uses actual node radii, no overlap. */
export const LAYOUT_CONFIG = {
  type: 'd3-force' as const,
  link: { distance: 380 },
  manyBody: { strength: -1200 },
  alphaDecay: 0.012,
  alphaMin: 0.001,
  animated: true,
};

/** Same layout but tighter spacing for large graphs (>50 nodes). */
export const LARGE_GRAPH_CONFIG = {
  type: 'd3-force' as const,
  link: { distance: 300 },
  manyBody: { strength: -800 },
  gravity: 0.03,
  alphaDecay: 0.01,
  alphaMin: 0.001,
  animated: true,
};

export const NODE_SIZE_TIERS = {
  core: { scale: 1.3 },
  normal: { scale: 1.0 },
  edge: { scale: 0.8 },
} as const;

export function getNodeSizeTier(degree: number, confidence: number): 'core' | 'normal' | 'edge' {
  if (degree >= 5 || confidence >= 0.9) return 'core';
  if (degree <= 1 && confidence < 0.9) return 'edge';
  return 'normal';
}

/** Layout collision radius for a given tier. Used by force layout's nodeSize callback. */
export function getNodeLayoutSize(tier: 'core' | 'normal' | 'edge'): number {
  return Math.round((BASE_NODE_SIZE * NODE_SIZE_TIERS[tier].scale) / 2) + NODE_SPACING / 2;
}
