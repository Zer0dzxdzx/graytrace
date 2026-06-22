import type { RiskLevel, RiskType, QualityIssueType } from '../../../contracts/generated/types';

export const entityTypeColor: Record<string, string> = {
  account: 'blue',
  group: 'cyan',
  link: 'purple',
  platform: 'green',
  tool: 'orange',
  amount: 'red',
  slang: 'orange',
  contact: 'blue',
};

export const RISK_LEVEL_META: Record<RiskLevel, { label: string; shortLabel: string; color: string; bg: string }> = {
  high: { label: '高危', shortLabel: '高', color: '#ef4444', bg: 'rgba(239,68,68,0.08)' },
  medium: { label: '中危', shortLabel: '中', color: '#f97316', bg: 'rgba(249,115,22,0.08)' },
  low: { label: '低危', shortLabel: '低', color: '#3b82f6', bg: 'rgba(59,130,246,0.08)' },
};

// 5 类 RiskType（Day 10 PR-A 扩展）+ other 的中文展示映射。
// 用 Record<RiskType, ...> 强类型：契约枚举再扩时 tsc 会强制补全这里，避免漏映射甩英文枚举给用户。
export const RISK_TYPE_META: Record<RiskType, { label: string; color: string }> = {
  fraud_traffic: { label: '诈骗引流', color: '#ef4444' },
  tool_trade: { label: '工具贩卖', color: '#f97316' },
  account_trade: { label: '账号交易', color: '#a855f7' },
  job_scam: { label: '兼职刷单', color: '#eab308' },
  cheating: { label: '刷量作弊', color: '#06b6d4' },
  other: { label: '其他', color: '#94a3b8' },
};

// 3 类报告质检问题（QualityIssue.type）的中文标签 + 配色 + 图标，用于 Report 页 section 级展示。
// 同样 Record<QualityIssueType, ...> 强类型，枚举再扩 tsc 强制补全。
export const QUALITY_ISSUE_META: Record<QualityIssueType, { label: string; color: string; icon: string }> = {
  no_evidence: { label: '无证据论断', color: '#fa8c16', icon: '⚠' },
  sensitive_leak: { label: '敏感泄漏', color: '#cf1322', icon: '⛔' },
  over_inference: { label: '过度推断', color: '#d48806', icon: '⚠' },
};

export const DESIGN_TOKENS = {
  sidebar: {
    bg: '#0a0e1a',
    bgGradient: 'linear-gradient(180deg, #0a0e1a 0%, #0d1b2f 40%, #101a33 100%)',
    text: 'rgba(180,195,220,0.75)',
    textMuted: 'rgba(136,160,200,0.4)',
    activeBg: 'rgba(59,130,246,0.15)',
    activeText: '#60a5fa',
    divider: 'rgba(255,255,255,0.06)',
    sectionLabel: 'rgba(136,160,200,0.4)',
  },
  header: {
    bg: 'rgba(255,255,255,0.85)',
    blur: 'blur(20px)',
    border: 'rgba(0,0,0,0.06)',
  },
  content: {
    bg: '#f7f8fa',
  },
  chart: {
    primary: '#3b82f6',
    success: '#22c55e',
    warning: '#f59e0b',
    danger: '#ef4444',
  },
  accent: {
    blue: '#3b82f6',
    indigo: '#6366f1',
    cyan: '#06b6d4',
    green: '#10b981',
    purple: '#7c3aed',
    red: '#ef4444',
    orange: '#f97316',
  },
};

export const DESIGN_TOKENS_SHADOW = {
  card: '0 1px 3px rgba(0,0,0,0.04), 0 4px 16px rgba(0,0,0,0.03)',
  cardHover: '0 2px 6px rgba(0,0,0,0.06), 0 8px 24px rgba(0,0,0,0.06)',
  sidebar: '2px 0 40px rgba(0,0,0,0.3)',
  activeGlow: '0 0 20px rgba(59,130,246,0.12)',
};

export const DESIGN_TOKENS_RADIUS = {
  card: '20px',
  navItem: '10px',
  tag: '20px',
  button: '8px',
};

export const ENTITY_TYPE_META: Record<string, { label: string; icon: string; color: string }> = {
  account: { label: '账号', icon: '👤', color: '#1677ff' },
  group: { label: '群组', icon: '💬', color: '#13c2c2' },
  link: { label: '链接', icon: '🔗', color: '#722ed1' },
  platform: { label: '平台', icon: '🏗️', color: '#52c41a' },
  tool: { label: '工具', icon: '🔧', color: '#fa8c16' },
  amount: { label: '金额', icon: '💰', color: '#ff4d4f' },
  slang: { label: '黑话', icon: '🗣️', color: '#fa8c16' },
  contact: { label: '联系方式', icon: '📞', color: '#1677ff' },
};
