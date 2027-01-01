import type { AgentName, AgentStatus } from '../../../contracts/generated/types';

/** 四步的名称，和首页、README 一致。 */
export const AGENT_NAME_LABEL: Record<AgentName, string> = {
  compliance_clean: '合规清洗',
  classify_extract: '分类抽取',
  cluster_link: '关系绑定',
  report_qa: '研判质检',
};

export const AGENT_OVERVIEW_DESCRIPTION: Record<AgentName, string> = {
  compliance_clean: '脱敏与规范化处理',
  classify_extract: '实体与风险线索抽取',
  cluster_link: '按规则把实体连成关系',
  report_qa: '结论可追溯性校验',
};

export const AGENT_STATUS_DISPLAY_LABEL: Record<AgentStatus, string> = {
  pending: '等待中',
  running: '执行中',
  success: '已通过',
  failed: '未通过',
};

export const AGENT_PIPELINE_ORDER: AgentName[] = [
  'compliance_clean',
  'classify_extract',
  'cluster_link',
  'report_qa',
];
