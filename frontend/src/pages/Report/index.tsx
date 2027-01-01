import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, Link, useLocation, useNavigate } from 'react-router-dom';
import { App, Typography } from 'antd';
import type { QualityIssue } from '../../../../contracts/generated/types';
import type { AnalysisRunResult } from '../../api/analyze';
import type { ReviewDecision } from '../../api/cases';
import EmptyState from '../../components/EmptyState';
import { QcMark, TickIcon } from '../../components/Marks';
import { scrollPace } from '../../components/Marks/motion';
import NoResult from '../../components/NoResult';
import PageHeader, { type Figure } from '../../components/PageHeader';
import Section from '../../components/Section';
import SourceStrip from '../../components/SourceStrip';
import { quotesFor } from '../../components/SourceStrip/quotes';
import { useWithTimes } from '../../components/SourceStrip/useWithTimes';
import StepPager from '../../components/StepPager';
import { useAnalysisStore } from '../../store/analysisStore';
import { keepAmounts } from '../../utils/amounts';
import { countEvidence, reportChapters, riskSentence, templateNote, type ReportChapter } from '../../utils/report';
import { formatTime } from '../../utils/time';
import { completeSnapshot } from '../Review/snapshot';
import Chapter from './Chapter';
import { buildDisposalPlan, groupByAction, priorityLabel, type DisposalPlanItem } from './disposalPlan';
import type { Picked, PickOwner } from './picked';
import { qualityIssueLabel } from './reportDisplay';
import { applyDecisions, BEFORE_REVIEW_NOTE } from './reviewed';
import SourceRefs from './SourceRefs';
import { toMarkdown } from './toMarkdown';
import { toPrintHtml } from './toPrintHtml';
import './style.css';

const TITLE = '研判报告';
const SUBTITLE = '每条结论都连到原文。没有依据、说得太满或漏了敏感信息的，质检会标出来。';

/** 质检问题多的时候先列前几条 */
const ISSUE_LIMIT = 6;
/** 处置项先列最要紧的几个 */
const PLAN_LIMIT = 6;
/** 导出以后，对勾在按钮上停多久 */
const DONE_MS = 1800;

const SEVERITIES: Record<string, { label: string; rank: number; tag: string }> = {
  critical: { label: '严重', rank: 0, tag: 'wb-tag wb-tag--fill' },
  warning: { label: '警告', rank: 1, tag: 'wb-tag' },
  info: { label: '提示', rank: 2, tag: 'wb-tag' },
};

const PRIORITY_TAGS: Record<DisposalPlanItem['priority'], string> = {
  high: 'wb-tag wb-tag--fill',
  medium: 'wb-tag',
  low: 'wb-tag',
};

function shortId(id: string) {
  return id.length > 14 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
}

function scrollToSection(el: HTMLElement) {
  el.scrollIntoView({ behavior: scrollPace(), block: 'center' });
}

function planOwner(item: DisposalPlanItem, data: AnalysisRunResult): PickOwner {
  const entity = item.targetType === 'entity' ? data.entities.find((candidate) => candidate.id === item.targetId) : undefined;
  return {
    from: item.id,
    evidenceIds: item.evidenceIds,
    phrases: entity ? [entity.valueMasked] : undefined,
    why: <><b>{item.targetLabel}。</b>{item.action}</>,
  };
}

function QualityIssues({ issues, chapters }: { issues: QualityIssue[]; chapters: ReportChapter[] }) {
  const [expanded, setExpanded] = useState(false);
  const sorted = [...issues].sort((a, b) => (SEVERITIES[a.severity]?.rank ?? 3) - (SEVERITIES[b.severity]?.rank ?? 3));
  const canFold = sorted.length > ISSUE_LIMIT + 1;

  function goTo(sectionId: string) {
    const chapter = document.getElementById(sectionId);
    if (!chapter) return;
    scrollToSection(chapter);
    chapter.querySelector('h3')?.focus({ preventScroll: true });
  }

  return (
    <Section title="质检问题" note="以下问题需要在发布前复核确认。">
      <ul className="report-issues report-issues--all">
        {(canFold && !expanded ? sorted.slice(0, ISSUE_LIMIT) : sorted).map((issue) => {
          const severity = SEVERITIES[issue.severity];
          const chapter = chapters.find((item) => item.id === issue.sectionId);
          return (
            <li key={issue.id} data-severity={issue.severity}>
              {issue.severity === 'info' ? <span /> : <QcMark passed={false} />}
              <strong>{qualityIssueLabel(issue.type)}</strong>
              <span className={severity?.tag ?? 'wb-tag'}>{severity?.label ?? issue.severity}</span>
              <span>{issue.message}</span>
              {chapter ? (
                <button type="button" className="wb-link" onClick={() => goTo(chapter.id)}>{chapter.number ? `看${chapter.label}这一章` : `看${chapter.label}`}</button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {canFold ? (
        <button type="button" className="wb-btn wb-btn--small report-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? `只看前 ${ISSUE_LIMIT} 条` : `显示全部 ${sorted.length} 条`}
        </button>
      ) : null}
    </Section>
  );
}

interface DisposalPlanProps {
  plan: DisposalPlanItem[];
  data: AnalysisRunResult;
  picked: Picked | null;
  onPick: (owner: PickOwner, source: string) => void;
}

/** 一个动作一行，要处理的对象排在右边。 */
function DisposalPlan({ plan, data, picked, onPick }: DisposalPlanProps) {
  const [expanded, setExpanded] = useState(false);
  const canFold = plan.length > PLAN_LIMIT + 1;
  const folded = canFold && !expanded;

  return (
    <Section
      title="对抗方案清单"
      note={`${folded ? `按风险和置信度列出前 ${PLAN_LIMIT} 项，共 ${plan.length} 项。` : `共 ${plan.length} 项，按风险和置信度排。`}每个对象都标着出自哪条材料。`}
    >
      <table className="wb-table report-plan">
        <thead>
          <tr>
            <th scope="col">处置动作</th>
            <th scope="col">对象和出处</th>
          </tr>
        </thead>
        <tbody>
          {groupByAction(folded ? plan.slice(0, PLAN_LIMIT) : plan).map((group) => (
            <tr key={group[0].id}>
              <th scope="row">
                <span className="report-plan__name">
                  <strong>{group[0].action}</strong>
                  <span className={PRIORITY_TAGS[group[0].priority]}>{priorityLabel(group[0].priority)}</span>
                </span>
                <p className="wb-note">{group[0].reason}</p>
              </th>
              <td>
                <ul className="report-plan__targets">
                  {group.map((item) => {
                    const owner = planOwner(item, data);
                    return (
                      <li key={item.id} className={picked?.from === item.id ? 'is-picked' : undefined}>
                        <b>{item.targetLabel}</b>
                        <SourceRefs owner={owner} quotes={quotesFor(data, owner.evidenceIds, owner.phrases)} picked={picked} onPick={onPick} />
                      </li>
                    );
                  })}
                </ul>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {canFold ? (
        <button type="button" className="wb-btn wb-btn--small report-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? `只看前 ${PLAN_LIMIT} 项` : `显示全部 ${plan.length} 项`}
        </button>
      ) : null}
    </Section>
  );
}

interface ReportViewProps {
  result: AnalysisRunResult;
  report: NonNullable<AnalysisRunResult['report']>;
  reviewDecisions: ReviewDecision[];
  /** 看板上显示的是不是同一份分析 */
  onDashboard: boolean;
  prev: { to: string; label: string };
}

function ReportView({ result, report, reviewDecisions, onDashboard, prev }: ReportViewProps) {
  const { message } = App.useApp();
  const { hash } = useLocation();
  const data = useWithTimes(result);
  const chapters = useMemo(() => reportChapters(data, report.sections), [data, report]);
  const { kept, rejectedRisks, verdictOf } = useMemo(() => applyDecisions(data, reviewDecisions), [data, reviewDecisions]);

  const plan = useMemo(() => buildDisposalPlan(kept), [kept]);
  const [picked, setPicked] = useState<Picked | null>(() => {
    // 一进来就能看到最要紧那条的原文。没有风险结论时不替用户选
    const first = plan[0];
    if (first.targetType === 'sample') return null;
    const owner = planOwner(first, data);
    return { ...owner, source: quotesFor(data, owner.evidenceIds, owner.phrases)[0]?.key };
  });
  const [open, setOpen] = useState(false);

  /** 导出过几次。每按一次，对勾重新画一遍，过一会儿自己消失 */
  const [exported, setExported] = useState(0);
  const doneTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(doneTimer.current), []);

  function pick(owner: PickOwner, source?: string) {
    setPicked({ ...owner, source });
    setOpen(true);
  }

  // 从别的页面跳过来：#section-003 直接到那一章；#entity-xxx 到写它那条材料的章节（整批的总述什么都引用，排在后面），并显示它的原文
  useEffect(() => {
    let sectionId = hash.startsWith('#section-') ? hash.slice(1) : '';
    if (hash.startsWith('#entity-')) {
      const entity = data.entities.find((candidate) => candidate.id === hash.slice('#entity-'.length));
      if (!entity) return;
      const evidenceIds = new Set(entity.evidenceIds);
      const citing = chapters.filter(({ section }) => section.evidenceIds?.some((id) => evidenceIds.has(id)));
      if (citing.length === 0) return;
      sectionId = (citing.find((chapter) => chapter.number) ?? citing[0]).id;
      setPicked({ from: hash, evidenceIds: entity.evidenceIds, phrases: [entity.valueMasked], why: <b>{keepAmounts(entity.valueMasked)}</b> });
      setOpen(true);
    }
    const chapter = sectionId && document.getElementById(sectionId);
    if (chapter) scrollToSection(chapter);
  }, [hash, data, chapters]);

  const quotes = picked
    ? quotesFor(data, picked.evidenceIds, picked.phrases).filter((quote) => !picked.source || quote.key === picked.source)
    : [];

  const issues = report.qualityIssues ?? [];
  const criticalCount = issues.filter((issue) => issue.severity === 'critical').length;
  const highRiskCount = kept.riskFindings.filter((finding) => finding.riskLevel === 'high').length;
  const rejectedCount = reviewDecisions.filter((item) => item.decision === 'rejected').length;
  const counts = countEvidence(report, data.evidenceItems);
  const templated = templateNote(report);

  const figures: Figure[] = [
    { value: report.sections.length, label: '个章节' },
    { value: kept.riskFindings.length, label: '条风险结论' },
  ];
  if (highRiskCount > 0) figures.push({ value: highRiskCount, label: '条高危', tone: 'red' });
  if (rejectedRisks > 0) figures.push({ value: rejectedRisks, label: '条已驳回' });
  figures.push({ value: issues.length, label: '个质检问题' });

  const exportInput = {
    report,
    cleanIntels: data.cleanIntels,
    entities: data.entities,
    clusters: undefined,
    evidenceItems: data.evidenceItems,
    riskFindings: data.riskFindings,
    relations: data.relations,
    reviewDecisions,
  };

  function handleExportMarkdown() {
    const blob = new Blob([toMarkdown(exportInput)], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const date = new Date().toISOString().slice(0, 10);
    a.download = `report-${report.id || 'unknown'}-${date}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setExported((count) => count + 1);
    clearTimeout(doneTimer.current);
    doneTimer.current = setTimeout(() => setExported(0), DONE_MS);
  }

  function handleExportPDF() {
    const iframe = document.createElement('iframe');
    iframe.style.display = 'none';
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument ?? iframe.contentWindow!.document;
    doc.write(toPrintHtml(exportInput));
    doc.close();

    iframe.contentWindow!.addEventListener('afterprint', () => {
      document.body.removeChild(iframe);
    });
    iframe.contentWindow!.focus();

    // 隐藏的 iframe 不排版，字体不会自己加载，要先取好再打印。取不到就用系统字体
    const fontReady = doc.fonts?.load('400 12pt Overpass').catch(() => undefined);
    // print() 会阻塞到打印对话框关闭，必须先弹反馈再 print，否则点击像没反应。
    // defer 一拍让 toast 先绘制，再唤起阻塞式打印窗口。
    message.success('正在打开打印窗口，请选择"另存为 PDF"完成导出');
    setTimeout(async () => {
      await fontReady;
      iframe.contentWindow!.print();
    }, 60);
  }

  return (
    <>
      <PageHeader
        title={TITLE}
        subtitle={SUBTITLE}
        figures={figures}
        extra={
          <>
            <button type="button" className="wb-btn report-export" onClick={handleExportPDF}>打印 / 导出 PDF</button>
            {/* 看得见的回答是按钮上的对勾，这一句给读屏软件 */}
            <span className="visually-hidden" aria-live="polite">{exported > 0 ? <span key={exported}>Markdown 报告已导出</span> : null}</span>
            <button type="button" className="wb-btn wb-btn--fill" onClick={handleExportMarkdown}>
              <span className="wb-btn__done">导出 Markdown{exported > 0 ? <TickIcon key={exported} /> : null}</span>
            </button>
          </>
        }
      />

      <Section title={report.title} className="report-overview">
        <p className="report-gist">{riskSentence(kept, rejectedRisks)}</p>
        {templated ? <p className="report-template">{templated}</p> : null}
        <dl className="report-facts">
          <div>
            <dt>报告编号</dt>
            <dd>
              <Typography.Text copyable={{ text: report.id, icon: ['复制', <Fragment key="done">已复制<TickIcon /></Fragment>], tooltips: false }}>
                <span title={report.id}>{shortId(report.id)}</span>
              </Typography.Text>
            </dd>
          </div>
          <div>
            <dt>创建时间</dt>
            <dd>{report.createdAt ? formatTime(report.createdAt) : '未知'}</dd>
          </div>
          <div className="report-facts__wide">
            <dt>证据数量</dt>
            <dd>{`留下\u00a0${counts.kept}\u00a0条，报告引用\u00a0${counts.cited}\u00a0条，写进各章\u00a0${counts.inChapters}\u00a0条`}</dd>
          </div>
          {criticalCount > 0 ? (
            <div>
              <dt>严重质检问题</dt>
              <dd>{`${criticalCount} 条`}</dd>
            </div>
          ) : null}
          {reviewDecisions.length > 0 ? (
            <div>
              <dt>人工复核记录</dt>
              <dd>{`${reviewDecisions.length} 条${rejectedCount > 0 ? `，其中驳回 ${rejectedCount} 条` : ''}，随报告一起导出`}</dd>
            </div>
          ) : null}
        </dl>
        {issues.length === 0 && report.sections.length > 0 ? (
          <p className="report-passed">
            <QcMark passed />
            <span><strong>质检没有发现问题。</strong>每一章都查过：引文、数字和账号对得上原文，没有说死的话，也没有漏掉的敏感信息。</span>
          </p>
        ) : null}
      </Section>

      {issues.length > 0 ? <QualityIssues issues={issues} chapters={chapters} /> : null}

      <DisposalPlan plan={plan} data={data} picked={picked} onPick={pick} />

      {data.evidenceItems.length > 0 ? (
        <SourceStrip
          quotes={quotes}
          why={picked?.why}
          open={open}
          onClose={() => setOpen(false)}
          empty={picked ? '选中的内容没有可核对的原文。' : '点任意一个「材料」，这里显示它的原文。'}
        />
      ) : null}

      <Section title="报告章节" note={rejectedRisks > 0 ? BEFORE_REVIEW_NOTE : undefined}>
        {report.sections.length === 0 ? <p className="wb-note">这份报告没有章节。</p> : null}
        {chapters.map((chapter) => (
          <Chapter
            key={chapter.id}
            chapter={chapter}
            verdict={chapter.finding && verdictOf('risk', chapter.finding.id)}
            issues={issues.filter((issue) => issue.sectionId === chapter.id)}
            data={data}
            picked={picked}
            onPick={pick}
            onDashboard={onDashboard}
          />
        ))}
      </Section>

      <StepPager prev={prev}>
        <Link className="wb-btn" to="/import">导入新情报</Link>
      </StepPager>
    </>
  );
}

function ReportPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const lastResult = useAnalysisStore((s) => s.lastResult);
  // 从案件复核过来时，案件的快照和复核记录放在路由状态里，优先于浏览器里的最近一次分析
  const state = useLocation().state as { analysisSnapshot?: AnalysisRunResult; reviewDecisions?: unknown; caseId?: string } | null;
  const result = state?.analysisSnapshot ?? lastResult ?? null;
  const reviewDecisions = Array.isArray(state?.reviewDecisions) ? (state.reviewDecisions as ReviewDecision[]) : [];

  const data = useMemo(() => result && completeSnapshot(result), [result]);
  const report = data?.report;

  if (data && report && (!id || !report.id || id === report.id)) {
    return (
      <ReportView
        key={report.id}
        result={data}
        report={report}
        reviewDecisions={reviewDecisions}
        onDashboard={lastResult?.report?.id === report.id}
        prev={state?.caseId ? { to: `/review/${state.caseId}`, label: '案件复核' } : { to: '/dashboard', label: '分析看板' }}
      />
    );
  }

  return (
    <>
      <PageHeader title={TITLE} subtitle={SUBTITLE} />
      <div className="report-empty">
        {data ? (
          <EmptyState
            title={report ? '未找到 ID 对应的分析报告' : '未找到分析报告'}
            actions={<Link className="wb-btn wb-btn--fill" to="/dashboard">返回看板</Link>}
          />
        ) : (
          <NoResult title="当前浏览器没有报告缓存" onDone={(demo) => navigate(demo.report ? `/report/${demo.report.id}` : '/dashboard')}>
            {id ? <>当前地址指向的报告编号是 <code className="wb-code">{id}</code>，但本地状态中没有可核对的报告。</> : '本地状态中没有可核对的报告。'}
            可以先跑一遍内置样例看看报告的样子，也可以重新导入情报。
          </NoResult>
        )}
      </div>
      <StepPager prev={{ to: '/dashboard', label: '分析看板' }} />
    </>
  );
}

export default ReportPage;
