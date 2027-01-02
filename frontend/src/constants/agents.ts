import type { AgentName, AgentStatus } from '../../../contracts/generated/types';

/** 四步的名称，和首页、README 一致。 */
export const AGENT_NAME_LABEL: Record<AgentName, string> = {
  compliance_clean: '合规清洗',
  classify_extract: '分类抽取',
  cluster_link: '关系绑定',
  report_qa: '研判质检',
};

export const AGENT_STATUS_DISPLAY_LABEL: Record<AgentStatus, string> = {
  pending: '等待中',
  running: '执行中',
  success: '已通过',
  failed: '未通过',
};
