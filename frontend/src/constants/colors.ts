import type { RiskLevel, RiskType, QualityIssueType, RelationType } from '../../../contracts/generated/types';

/** 数值和 styles/tokens.css 里的同名颜色一致。画 SVG 和配置 Ant Design 时用，页面样式请用 CSS 变量。 */
export const COLORS = {
  ink: '#10151c',
  mute: '#55616e',
  paper: '#ffffff',
  zone: '#eff3f7',
  rule: '#d5dbe2',
  blue: '#0057d0',
  blueTint: '#dbe9fd',
  teal: '#007f74',
  tealText: '#006e63',
  amber: '#ffb000',
  red: '#d9201a',
  redDeep: '#b01510',
} as const;

/** 只管叫什么。颜色在 workbench.css 的 .wb-risk：红色只给高危。 */
export const RISK_LEVEL_META: Record<RiskLevel, { label: string }> = {
  high: { label: '高危' },
  medium: { label: '中危' },
  low: { label: '低危' },
};

/** 一条线由下往上叠几层画成。width 和 dash 都是线宽的倍数，换粗细不用改图案。 */
export interface LineLayer {
  color: string;
  width: number;
  dash?: [number, number];
  cap?: 'round';
}

export interface RelationMeta {
  label: string;
  /** 关系名写成文字时的颜色 */
  text: string;
  /** 线上箭头的颜色；null 表示这种关系不画方向 */
  arrow: string | null;
  layers: LineLayer[];
}

/**
 * 只有两种关系有自己的颜色，其余三种是黑线加不同图案，黑白打印和色盲都分得开：
 * 使用工具 = 铁轨线，所在平台 = 圆点线，同主体 = 双线（像等号）。
 * 灰色虚线留给质检没通过的内容，这里不用。
 */
export const RELATION_META: Record<RelationType, RelationMeta> = {
  lures_to: { label: '引流至', text: COLORS.tealText, arrow: COLORS.paper, layers: [{ color: COLORS.teal, width: 1 }] },
  transacts_via: { label: '交易途径', text: COLORS.ink, arrow: COLORS.ink, layers: [{ color: COLORS.amber, width: 1 }] },
  uses_tool: {
    label: '使用工具',
    text: COLORS.ink,
    arrow: null,
    layers: [{ color: COLORS.ink, width: 1 }, { color: COLORS.paper, width: 0.5, dash: [0.75, 0.75] }],
  },
  on_platform: { label: '所在平台', text: COLORS.ink, arrow: null, layers: [{ color: COLORS.ink, width: 1, dash: [0, 1.5], cap: 'round' }] },
  same_operator: {
    label: '同主体',
    text: COLORS.ink,
    arrow: null,
    layers: [{ color: COLORS.ink, width: 1 }, { color: COLORS.paper, width: 0.4 }],
  },
};

/** 后端新增了关系类型、前端还没更新时，原样写出类型名，画普通黑线。 */
export function relationMeta(type: string): RelationMeta {
  return RELATION_META[type as RelationType]
    ?? { label: type, text: COLORS.ink, arrow: null, layers: [{ color: COLORS.ink, width: 1 }] };
}

/** 某种关系在给定线宽下要画的几层，直接展开到 <path> 或 <line> 上。 */
export function relationStrokes(type: string, width: number) {
  return relationMeta(type).layers.map((layer) => ({
    stroke: layer.color,
    strokeWidth: layer.width * width,
    strokeDasharray: layer.dash?.map((part) => part * width).join(' '),
    strokeLinecap: layer.cap,
  }));
}

// 5 类 RiskType（Day 10 PR-A 扩展）+ other 的中文展示映射。
// 用 Record<RiskType, ...> 强类型：契约枚举再扩时 tsc 会强制补全这里，避免漏映射甩英文枚举给用户。
export const RISK_TYPE_META: Record<RiskType, { label: string }> = {
  fraud_traffic: { label: '诈骗引流' },
  tool_trade: { label: '工具贩卖' },
  account_trade: { label: '账号交易' },
  job_scam: { label: '兼职刷单' },
  cheating: { label: '刷量作弊' },
  other: { label: '其他' },
};

/** 遇到前端还不认识的类型，原样写出类型名。 */
export function riskTypeLabel(type: string): string {
  return RISK_TYPE_META[type as RiskType]?.label ?? type;
}

// 3 类报告质检问题（QualityIssue.type）的中文标签，用于 Report 页 section 级展示。
// 同样 Record<QualityIssueType, ...> 强类型，枚举再扩 tsc 强制补全。
export const QUALITY_ISSUE_META: Record<QualityIssueType, { label: string }> = {
  no_evidence: { label: '无证据论断' },
  sensitive_leak: { label: '敏感泄漏' },
  over_inference: { label: '过度推断' },
};
