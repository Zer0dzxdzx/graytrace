import { useAnalysisStore } from '../../store/analysisStore';
import type { AnalysisRunResult } from '../../api/analyze';
import NoResult from '../../components/NoResult';
import PageHeader from '../../components/PageHeader';
import Section from '../../components/Section';
import StepPager from '../../components/StepPager';
import CleanDiff from './CleanDiff';
import './style.css';

// 顺序和内容对应 backend/core/safety.py 的 REDACTION_RULES（18 条）与 compliance_clean.py 的去重
const STEPS = [
  { label: 'URL 脱敏', detail: 'http/https、短链接、Telegram 链接' },
  { label: '账号脱敏', detail: '手机号、邮箱、QQ/微信、群号' },
  { label: '去重', detail: '完全一样的只留一条，相近的只计数' },
];

interface CleanGovernanceMetrics {
  cleanIntels: number | null;
  exactDuplicates: number | null;
  nearDuplicates: number | null;
  piiFlags: number | null;
}

function parseCleanSummary(summary: string | undefined): Partial<CleanGovernanceMetrics> {
  if (!summary) return {};
  return summary.split(',').reduce<Partial<CleanGovernanceMetrics>>((acc, part) => {
    const [rawKey, rawValue, ...extraParts] = part.trim().split('=');
    if (!rawKey || rawValue === undefined || extraParts.length > 0) return acc;
    const key = rawKey.trim();
    const valueText = rawValue.trim();
    if (!/^\d+$/.test(valueText)) return acc;
    const value = Number(valueText);
    if (key === 'cleanIntels') acc.cleanIntels = value;
    if (key === 'exactDuplicates') acc.exactDuplicates = value;
    if (key === 'nearDuplicates') acc.nearDuplicates = value;
    if (key === 'piiFlags') acc.piiFlags = value;
    return acc;
  }, {});
}

function formatMetricValue(value: number | null, suffix: string): string {
  return value === null ? '--' : `${value} ${suffix}`;
}

function getMetrics(lastResult: AnalysisRunResult): CleanGovernanceMetrics {
  const cleanStep = lastResult.agentSteps.find((step) => step.agentName === 'compliance_clean');
  const summary = parseCleanSummary(cleanStep?.outputSummary);
  return {
    cleanIntels: summary.cleanIntels ?? lastResult.cleanIntels.length,
    exactDuplicates: summary.exactDuplicates ?? null,
    nearDuplicates: summary.nearDuplicates ?? null,
    piiFlags: summary.piiFlags ?? lastResult.cleanIntels.flatMap((item) => item.piiFlags).length,
  };
}

export default function CleanAgentPage() {
  const lastInput = useAnalysisStore((s) => s.lastInput);
  const lastResult = useAnalysisStore((s) => s.lastResult);
  const hasData = Boolean(lastInput?.length && lastResult?.cleanIntels.length);
  const metrics = hasData && lastResult ? getMetrics(lastResult) : null;

  return (
    <div className="wb-page">
      <div className="wb-page__main">
        <PageHeader
          title="合规清洗"
          subtitle="纯本地正则匹配，不调大模型。脱敏 URL、邮箱、手机号、社交账号、群号等 PII。"
          figures={[
            { value: 18, label: '条 PII 规则' },
            { value: 0, label: '次大模型调用' },
          ]}
        />

        <Section title="脱敏前后对照">
          {hasData && lastInput && lastResult ? (
            <CleanDiff rawInputs={lastInput} cleanIntels={lastResult.cleanIntels} />
          ) : (
            <NoResult title="暂无情报数据">运行一次分析后，这里逐条展示哪些字被删掉、哪些被打码。</NoResult>
          )}
        </Section>
      </div>

      <aside className="wb-page__side" aria-label="清洗结果与步骤">
        {metrics ? (
          <Section title="清洗结果">
            <dl className="wb-facts">
              {[
                { label: '保留样本', value: formatMetricValue(metrics.cleanIntels, '条'), note: '进入后续分析的清洗文本' },
                { label: '精确重复', value: formatMetricValue(metrics.exactDuplicates, '条精确重复'), note: '脱敏后完全一致的样本' },
                { label: '近重复识别', value: formatMetricValue(metrics.nearDuplicates, '条近似话术'), note: 'SimHash 识别的重复话术' },
                { label: 'PII 命中', value: formatMetricValue(metrics.piiFlags, '个敏感标识'), note: 'URL、账号、手机号等，同一条里同类只计一次' },
              ].map((item) => (
                <div key={item.label}>
                  <dt>{item.label}</dt>
                  <dd>{item.value}</dd>
                  <dd className="wb-facts__note">{item.note}</dd>
                </div>
              ))}
            </dl>
          </Section>
        ) : null}

        <Section title="每条情报依次经过">
          <ol className="wb-steps clean-steps">
            {STEPS.map((step) => (
              <li key={step.label}>
                <strong>{step.label}</strong>
                <span>{step.detail}</span>
              </li>
            ))}
          </ol>
        </Section>
      </aside>

      <StepPager prev={{ to: '/import', label: '情报导入' }} next={lastResult ? { to: '/link', label: '关系绑定' } : undefined} />
    </div>
  );
}
