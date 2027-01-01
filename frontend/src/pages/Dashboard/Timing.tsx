import type { AgentName, AgentStep } from '../../../../contracts/generated/types';
import type { AnalysisRunResult } from '../../api/analyze';
import Section from '../../components/Section';
import { AGENT_NAME_LABEL, AGENT_STATUS_DISPLAY_LABEL } from '../../constants/agents';
import { templateChapters } from '../../utils/report';

/** 每一步用什么做的。只有抽取和写报告会用到大模型 */
const METHOD: Record<AgentName, string> = {
  compliance_clean: '不调大模型',
  // 结果里没有记大模型答了几条，所以只写一定对的
  classify_extract: '规则和词库，大模型可选',
  cluster_link: '不调大模型',
  report_qa: '大模型写，规则核对',
};

/** 大模型一次调用要几秒。写报告这一步比这还快，就一定没有实时调用 */
const LIVE_CALL_MS = 100;

function formatMs(ms: number): string {
  if (ms < 1) return '<1 ms';
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** 结果里没有「是否命中缓存」的标记，只能从用时和报告正文推断。拿不准就不说。 */
function isCacheHit({ agentSteps, report }: Pick<AnalysisRunResult, 'agentSteps' | 'report'>): boolean {
  const usesModel = agentSteps.filter((step) => step.agentName === 'classify_extract' || step.agentName === 'report_qa');
  return Boolean(report)
    && usesModel.some((step) => step.agentName === 'report_qa')
    && usesModel.every((step) => step.status === 'success' && step.durationMs < LIVE_CALL_MS)
    && templateChapters(report!).count === 0;
}

/** 大模型没给出结果时，报告是规则写的，不能记在大模型名下。 */
function methodOf(step: AgentStep, report: AnalysisRunResult['report']): string {
  if (step.agentName === 'report_qa' && report) {
    const { count, all } = templateChapters(report);
    if (count > 0) return all ? '规则写成，没有用大模型' : `大模型写，${count} 章由规则写`;
  }
  return METHOD[step.agentName];
}

function Step({ step, method }: { step: AgentStep; method: string }) {
  const status = AGENT_STATUS_DISPLAY_LABEL[step.status] ?? step.status;
  return (
    <li data-state={step.status === 'success' ? undefined : step.status}>
      <strong>{AGENT_NAME_LABEL[step.agentName] ?? step.agentName}</strong>
      <span>{method}</span>
      <em>
        {step.status === 'success' ? <><span className="visually-hidden">{status}</span>{formatMs(step.durationMs)}</> : status}
      </em>
    </li>
  );
}

/** 四步各用了多久，哪几步用了大模型。 */
function Timing({ data }: { data: AnalysisRunResult }) {
  const { agentSteps } = data;
  if (agentSteps.length === 0) return null;
  const total = formatMs(agentSteps.reduce((sum, step) => sum + step.durationMs, 0));
  const failed = agentSteps.filter((step) => step.status === 'failed').length;
  const cached = isCacheHit(data);

  return (
    <Section title={cached ? `命中缓存，用时 ${total}` : `用时 ${total}`} size="small" className="dash-timing">
      <ol className="wb-steps">{agentSteps.map((step) => <Step key={step.id} step={step} method={methodOf(step, data.report)} />)}</ol>
      {cached ? <p className="wb-note dash-note">没有联网，0 token。</p> : null}
      {failed > 0 ? <p className="wb-note dash-note">{`${failed} 步未通过，结果可能不完整。`}</p> : null}
    </Section>
  );
}

export default Timing;
