import type { AgentName, AgentStatus } from '../../../contracts/generated/types';

export const AGENT_NAME_LABEL: Record<AgentName, string> = {
  compliance_clean: '文本清洗',
  classify_extract: '实体抽取',
  cluster_link: '聚类链路',
  report_qa: '报告质检',
};

export const AGENT_STEP_DESCRIPTION: Record<AgentName, string> = {
  compliance_clean: '输入规范化与脱敏处理',
  classify_extract: '抽取账号、平台与黑话',
  cluster_link: '生成证据与实体关系',
  report_qa: '校验结论可追溯性',
};

export const AGENT_OVERVIEW_DESCRIPTION: Record<AgentName, string> = {
  compliance_clean: '脱敏与规范化处理',
  classify_extract: '实体与风险线索抽取',
  cluster_link: '证据关系归并',
  report_qa: '结论可追溯性校验',
};

export const AGENT_LOADING_LABEL: Record<AgentName, string> = {
  compliance_clean: '合规清洗',
  classify_extract: '实体抽取',
  cluster_link: '聚类链路',
  report_qa: '报告质检',
};

export const AGENT_STATUS_DISPLAY_LABEL: Record<AgentStatus, string> = {
  pending: '等待中',
  running: '执行中',
  success: '已通过',
  failed: '未通过',
};

export const AGENT_STATUS_SIGNAL_COLOR: Record<AgentStatus, string> = {
  pending: '#9aa4b2',
  running: '#2563eb',
  success: '#0f6f86',
  failed: '#b42318',
};

export const AGENT_STATUS_META: Record<AgentStatus, { label: string; color: string; bg: string }> = {
  pending: { label: AGENT_STATUS_DISPLAY_LABEL.pending, color: AGENT_STATUS_SIGNAL_COLOR.pending, bg: '#f1f5f9' },
  running: { label: AGENT_STATUS_DISPLAY_LABEL.running, color: AGENT_STATUS_SIGNAL_COLOR.running, bg: 'rgba(37,99,235,0.08)' },
  success: { label: AGENT_STATUS_DISPLAY_LABEL.success, color: AGENT_STATUS_SIGNAL_COLOR.success, bg: 'rgba(15,111,134,0.08)' },
  failed: { label: AGENT_STATUS_DISPLAY_LABEL.failed, color: AGENT_STATUS_SIGNAL_COLOR.failed, bg: 'rgba(180,35,24,0.08)' },
};

export const AGENT_PIPELINE_ORDER: AgentName[] = [
  'compliance_clean',
  'classify_extract',
  'cluster_link',
  'report_qa',
];

export const AGENT_ROUTE: Partial<Record<AgentName, string>> = {
  compliance_clean: '/clean',
  cluster_link: '/link',
};
