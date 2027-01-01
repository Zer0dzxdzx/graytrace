import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { AnalysisRunResult } from '../../api/analyze';
import ErrorBoundary from '../../components/ErrorBoundary';
import List from '../../components/List';
import { ArrowIcon, Confidence, RiskLevelTag } from '../../components/Marks';
import NoResult from '../../components/NoResult';
import PageHeader from '../../components/PageHeader';
import RelationGraph from '../../components/RelationGraph';
import { rankFindings, sourceList } from '../../components/RelationGraph/model';
import { pickedId, usePick } from '../../components/RelationGraph/usePick';
import RiskTypeDistribution from '../../components/RiskTypeDistribution';
import Section from '../../components/Section';
import SourceStrip from '../../components/SourceStrip';
import StepPager from '../../components/StepPager';
import { riskTypeLabel, RISK_LEVEL_META } from '../../constants/colors';
import { useAnalysisStore } from '../../store/analysisStore';
import { useGraphStore } from '../../store/graphStore';
import { countEvidence, EVIDENCE_COUNT_LABELS } from '../../utils/report';
import { useCreateCase } from '../Review/useCreateCase';
import EntityTable from './EntityTable';
import LexiconPendingDrawer from './components/LexiconPendingDrawer';
import LexiconStatusCard from './components/LexiconStatusCard';
import Timing from './Timing';
import './style.css';

const TITLE = '分析看板';
const LIST_LIMIT = 8;

/** 词库审核和这次分析的数据无关，有没有结果都能进。 */
function LexiconSection() {
  const [open, setOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  return (
    <Section title="词库审核" size="small" className="dash-lexicon" note="不依赖本次分析数据，可直接处理已发现的候选黑话。">
      <LexiconStatusCard onOpenDrawer={() => setOpen(true)} refreshKey={refreshKey} />
      <LexiconPendingDrawer open={open} onClose={() => setOpen(false)} onReviewed={() => setRefreshKey((key) => key + 1)} />
    </Section>
  );
}

function EmptyDashboard() {
  const navigate = useNavigate();

  return (
    <div className="wb-page">
      <div className="wb-page__main">
        <PageHeader title={TITLE} subtitle="分析完成后，这里显示关系图谱、风险结论和高危实体，每一项都能看到原文。" />
        <div className="dash-empty">
          <NoResult title="暂无分析数据" onDone={() => navigate('/clean')}>
            可以先跑一遍内置样例，看看看板的效果，也可以前往情报导入，提交自己的情报。
          </NoResult>
        </div>
      </div>
      <aside className="wb-page__side" aria-label="词库审核"><LexiconSection /></aside>
      <StepPager prev={{ to: '/link', label: '关系绑定' }} />
    </div>
  );
}

function SaveCaseActions({ data }: { data: AnalysisRunResult }) {
  const { busy, error, saveLatest } = useCreateCase();

  return (
    <div className="wb-actions dash-actions">
      <button type="button" className="wb-btn" disabled={busy} onClick={() => saveLatest(data)}>{busy ? '正在保存…' : '保存为案件'}</button>
      {data.report
        ? <Link className="wb-btn wb-btn--fill" to={`/report/${data.report.id}`}>查看报告<ArrowIcon /></Link>
        : <Link className="wb-btn" to="/import">上传更多情报</Link>}
      {error ? (
        <div className="wb-alert wb-alert--red" role="alert">
          <strong>案件保存失败</strong>
          <p>{error}</p>
        </div>
      ) : null}
    </div>
  );
}

function levelSummary(data: AnalysisRunResult): string {
  return (['high', 'medium', 'low'] as const)
    .map((level) => [data.riskFindings.filter((finding) => finding.riskLevel === level).length, RISK_LEVEL_META[level].label] as const)
    .filter(([count]) => count > 0)
    .map(([count, label]) => `${count} ${label}`)
    .join(' ');
}

function Dashboard({ data }: { data: AnalysisRunResult }) {
  const { hash } = useLocation();
  const selectEntity = useGraphStore((s) => s.selectEntity);
  const setPinnedEntityIds = useGraphStore((s) => s.setPinnedEntityIds);
  const { model, view, open, pick, clear, close, showSection } = usePick(data);

  // 从报告的某一章跳过来：#section-003 圈出这一章涉及的全部实体
  useEffect(() => {
    const id = hash.match(/^#(section-\d{3})$/)?.[1];
    const section = id ? data.report?.sections[Number(id.slice(-3)) - 1] : undefined;
    const cited = new Set(section?.evidenceIds);
    const matched = data.entities.filter((entity) => entity.evidenceIds.some((evidenceId) => cited.has(evidenceId)));
    selectEntity(matched[0]?.id ?? null);
    setPinnedEntityIds(matched.map((entity) => entity.id));
    if (id && section) showSection(id);
  }, [data, hash, selectEntity, setPinnedEntityIds, showSection]);

  const findings = rankFindings(data.riskFindings);
  const highRisk = [...model.entities.values()]
    .filter((facts) => facts.risk === 'high')
    .sort((a, b) => b.entity!.confidence - a.entity!.confidence || b.relations.length - a.relations.length);
  const levels = levelSummary(data);
  const evidence = data.report ? countEvidence(data.report, data.evidenceItems) : { kept: data.evidenceItems.length };

  return (
    <div className="wb-page wb-page--mix dash">
      <div className="wb-page__main">
        <PageHeader
          title={TITLE}
          figures={[
            { value: data.entities.length, label: '个实体' },
            { value: data.relations.length, label: '条关系' },
            { value: findings.length, label: `条风险结论${levels ? `，${levels}` : ''}` },
            { value: highRisk.length, label: '个高危实体', tone: highRisk.length > 0 ? 'red' : undefined },
          ]}
        />
        <ErrorBoundary fallbackTitle="图谱渲染失败">
          <RelationGraph model={model} view={view} onPick={pick} onClear={clear} />
        </ErrorBoundary>
        {view ? <SourceStrip quotes={view.quotes} why={view.why} open={open} onClose={close} empty="选中的内容没有可核对的原文。" /> : null}
        <EntityTable model={model} pickedId={pickedId(view, 'entity')} onPick={(id) => pick('entity', id)} />
        <div className="wb-split dash-more">
          <Section title="风险类型分布" size="small"><RiskTypeDistribution riskFindings={data.riskFindings} /></Section>
          <Section title="证据数量" size="small">
            <dl className="wb-facts">
              {Object.entries(evidence).map(([key, count]) => (
                <div key={key}><dt>{EVIDENCE_COUNT_LABELS[key as keyof typeof EVIDENCE_COUNT_LABELS]}</dt><dd>{`${count} 条`}</dd></div>
              ))}
            </dl>
            {data.report ? <p className="wb-note dash-note">后一个数都包含在前一个数里。</p> : null}
          </Section>
        </div>
      </div>

      <aside className="wb-page__side" aria-label="结论与下一步">
        <SaveCaseActions data={data} />
        <Section title={`${findings.length} 条风险结论`} extra={findings.length > 0 ? '置信度' : null} className="dash-findings">
          <List
            label={`${findings.length} 条风险结论`}
            pickedKey={pickedId(view, 'finding')}
            onPick={(id) => pick('finding', id)}
            limit={LIST_LIMIT}
            empty="这批材料没有得出风险结论。"
            items={findings.map((finding) => ({
              key: finding.id,
              lead: <RiskLevelTag level={finding.riskLevel} />,
              title: riskTypeLabel(finding.riskType),
              note: sourceList(model.findingNumbers.get(finding.id)!),
              value: <Confidence value={finding.confidence} />,
            }))}
          />
        </Section>
        <Section
          title={highRisk.length > 0 ? `先查这 ${highRisk.length} 个高危实体` : '高危实体'}
          extra={highRisk.length > 0 ? '置信度' : null}
          className="dash-high"
        >
          <List
            label="高危实体"
            pickedKey={pickedId(view, 'entity')}
            onPick={(id) => pick('entity', id)}
            limit={LIST_LIMIT}
            unit="个"
            empty="没有高危实体。"
            items={highRisk.map((facts) => ({
              key: facts.id,
              lead: <i className="wb-ring wb-ring--red" />,
              title: facts.name,
              note: facts.typeLabel,
              value: <Confidence value={facts.entity!.confidence} />,
            }))}
          />
          {data.entities.length > 0 ? (
            <button
              type="button"
              className="wb-link dash-to-table"
              onClick={() => document.getElementById('risk-entity-table')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            >
              查看完整实体表
            </button>
          ) : null}
        </Section>
        <Timing data={data} />
        <LexiconSection />
      </aside>

      <StepPager
        prev={{ to: '/link', label: '关系绑定' }}
        next={data.report ? { to: `/report/${data.report.id}`, label: '研判报告' } : undefined}
      />
    </div>
  );
}

export default function DashboardPage() {
  const data = useAnalysisStore((s) => s.lastResult);
  return data ? <Dashboard data={data} /> : <EmptyDashboard />;
}
