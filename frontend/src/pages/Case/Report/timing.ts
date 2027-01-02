import type { AgentName, AgentStep } from '../../../../../contracts/generated/types';
import type { AnalysisRunResult } from '../../../api/analyze';
import { AGENT_NAME_LABEL, AGENT_STATUS_DISPLAY_LABEL } from '../../../constants/agents';
import { templateChapters, templateNote } from '../../../utils/report';

type Ran = Pick<AnalysisRunResult, 'agentSteps' | 'report'>;

export interface StepLine {
  name: string;
  /** 用什么做的 */
  method: string;
  /** 用了多久，没做完的写状态 */
  took: string;
}

export interface Timing {
  /** 「四步共 25 毫秒。」 */
  total: string;
  steps: StepLine[];
  /** 有步骤没做成，报告可能不完整 */
  warning: string | null;
}

const NO_MODEL = '没有用大模型';

/** 大模型一次调用要几秒。写报告这一步比这还快，就一定没有实时调用 */
const LIVE_CALL_MS = 100;
const COUNT_WORDS = ['', '一', '两', '三', '四'];

function duration(ms: number): string {
  if (ms < 1) return '不到 1 毫秒';
  return ms < 1000 ? `${Math.round(ms)} 毫秒` : `${(ms / 1000).toFixed(1)} 秒`;
}

/** 结果里没有「是否用了存好的回答」的标记，只能从用时和报告正文推断。拿不准就不说。 */
function isFromCache({ agentSteps, report }: Ran): boolean {
  const usesModel = agentSteps.filter(
    (step) => step.agentName === 'classify_extract' || step.agentName === 'report_qa',
  );
  return (
    Boolean(report) &&
    usesModel.some((step) => step.agentName === 'report_qa') &&
    usesModel.every((step) => step.status === 'success' && step.durationMs < LIVE_CALL_MS) &&
    templateChapters(report!).count === 0
  );
}

function extractMethod({ llmAnswers }: AgentStep): string {
  // 以前存的案件没记大模型答了几条
  if (llmAnswers == null) return '规则和词库，也可能用了大模型';
  return llmAnswers > 0
    ? `规则和词库，${llmAnswers} 条用了大模型的回答`
    : `规则和词库，${NO_MODEL}`;
}

/** 大模型没给出结果时，报告是规则写的，不能记在大模型名下。 */
function reportMethod(report: Ran['report']): string {
  const { count, all } = templateChapters(report ?? { sections: [] });
  if (count === 0) return '大模型写，规则核对';
  return all ? `规则写，${NO_MODEL}` : `大模型写，${count} 章由规则写`;
}

/** 只有抽取和写报告会用到大模型 */
function methodOf(step: AgentStep, report: Ran['report']): string {
  const methods: Record<AgentName, string> = {
    compliance_clean: NO_MODEL,
    classify_extract: extractMethod(step),
    cluster_link: NO_MODEL,
    report_qa: reportMethod(report),
  };
  return methods[step.agentName];
}

/** 四步各用了多久，哪几步用了大模型。结果里没有步骤就是 null。 */
export function timingOf(data: Ran): Timing | null {
  const { agentSteps, report } = data;
  if (agentSteps.length === 0) return null;
  const total = duration(agentSteps.reduce((sum, step) => sum + step.durationMs, 0));
  const failed = agentSteps.filter((step) => step.status === 'failed').length;
  return {
    total: `${COUNT_WORDS[agentSteps.length] ?? ` ${agentSteps.length} `}步共 ${total}${isFromCache(data) ? '，大模型的回答是以前存下的' : ''}。`,
    steps: agentSteps.map((step) => ({
      name: AGENT_NAME_LABEL[step.agentName] ?? step.agentName,
      method: methodOf(step, report),
      took:
        step.status === 'success'
          ? duration(step.durationMs)
          : (AGENT_STATUS_DISPLAY_LABEL[step.status] ?? step.status),
    })),
    warning: failed > 0 ? `分析有 ${failed} 步没做成，结果可能不完整。` : null,
  };
}

/** 说明文字是谁写的：全是规则、一部分是规则、全是大模型。没有报告就是 null。 */
export function writtenBy(report: Ran['report']): string | null {
  if (!report || report.sections.length === 0) return null;
  return templateNote(report) ?? '这份报告由大模型写成，引文和号码由规则核对过。';
}
