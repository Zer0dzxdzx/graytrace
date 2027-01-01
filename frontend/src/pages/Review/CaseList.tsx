import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { AnalysisRunResult } from '../../api/analyze';
import { listCases, type CaseListItem, type CaseStatus } from '../../api/cases';
import EmptyState from '../../components/EmptyState';
import { ArrowIcon, Confidence, RiskLevelTag } from '../../components/Marks';
import PageHeader from '../../components/PageHeader';
import { rankFindings } from '../../components/RelationGraph/model';
import Section from '../../components/Section';
import { markText, quotesFor } from '../../components/SourceStrip/quotes';
import StepPager from '../../components/StepPager';
import { riskTypeLabel } from '../../constants/colors';
import DEMO_INTEL from '../../constants/demoIntel';
import { useAnalysisStore } from '../../store/analysisStore';
import { messageOf } from '../../utils/errors';
import { formatTime } from '../../utils/time';
import CaseTitle from './CaseTitle';
import { caseStatusLabel } from './labels';
import MoreEntrances from './MoreEntrances';
import { completeSnapshot } from './snapshot';
import { useCreateCase } from './useCreateCase';

const FILTERS: Array<{ value: CaseStatus | 'all'; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'new', label: '待复核' },
  { value: 'in_review', label: '复核中' },
  { value: 'closed', label: '已关闭' },
];

const CAPABILITIES = [
  { label: '通过', description: '确认有效结论' },
  { label: '驳回', description: '标记误报或证据不足' },
  { label: '复核留痕', description: '保存人工判断记录' },
];

function CaseTable({ cases }: { cases: CaseListItem[] }) {
  return (
    <table className="wb-table review-cases">
      <thead>
        <tr>
          <th>案件</th>
          <th>状态</th>
          <th className="wb-table__num wb-only-wide">实体</th>
          <th className="wb-table__num wb-only-wide">风险</th>
          <th className="wb-table__num wb-only-wide">复核记录</th>
          <th><span className="visually-hidden">进入复核</span></th>
        </tr>
      </thead>
      <tbody>
        {cases.map((item) => (
          <tr key={item.id}>
            <td>
              <Link className="wb-table__pick" to={`/review/${item.id}`} aria-label={`进入复核 ${item.title}`}><CaseTitle title={item.title} /></Link>
              <small>{`更新于 ${formatTime(item.updatedAt)}`}</small>
              <small className="wb-only-phone">
                {`${item.entityCount} 个实体，${item.riskCount} 条风险结论，${item.reviewDecisionCount} 条记录`}
              </small>
            </td>
            <td><span className={item.status === 'in_review' ? 'wb-tag wb-tag--fill' : 'wb-tag'}>{caseStatusLabel(item.status)}</span></td>
            <td className="wb-table__num wb-only-wide">{item.entityCount}</td>
            <td className="wb-table__num wb-only-wide">{item.riskCount}</td>
            <td className="wb-table__num wb-only-wide">{item.reviewDecisionCount}</td>
            <td className="review-cases__go"><ArrowIcon /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** 保存之前先让人看一眼：最近这次分析里最该先复核的是哪一条，依据是哪一句。 */
function LatestPreview({ result }: { result: AnalysisRunResult }) {
  const snapshot = completeSnapshot(result);
  const risk = rankFindings(snapshot.riskFindings)[0];
  const quote = quotesFor(snapshot, risk?.evidenceIds ?? [])[0]
    ?? quotesFor(snapshot, snapshot.evidenceItems.slice(0, 1).map((item) => item.id))[0];

  return (
    <Section title="最近分析快照复核预览" size="small">
      <ul className="wb-figures">
        <li><b>{snapshot.entities.length}</b>个实体</li>
        <li><b>{snapshot.riskFindings.length}</b>条风险结论</li>
        <li><b>{snapshot.relations.length}</b>条关系</li>
      </ul>
      <h3>优先复核风险</h3>
      {risk ? (
        <p className="review-first">
          <RiskLevelTag level={risk.riskLevel} />
          <strong>{riskTypeLabel(risk.riskType)}</strong>
          <Confidence value={risk.confidence} />
        </p>
      ) : (
        <p className="wb-note">未识别到风险，仍可保存案件复核实体与关系。</p>
      )}
      <h3>证据摘录</h3>
      {quote ? (
        <blockquote className="review-quote">
          <span>{quote.label}</span>
          <p>{markText(quote.text, quote.marks).map((piece, i) => (piece.marked ? <mark key={i}>{piece.text}</mark> : piece.text))}</p>
        </blockquote>
      ) : (
        <p className="wb-note">暂无证据摘录</p>
      )}
    </Section>
  );
}

function CaseList() {
  const lastResult = useAnalysisStore((state) => state.lastResult);
  const [cases, setCases] = useState<CaseListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [filter, setFilter] = useState<CaseStatus | 'all'>('all');
  const creation = useCreateCase();

  useEffect(() => {
    let active = true;
    setCases(null);
    setError(null);
    listCases()
      .then((page) => {
        if (active) setCases(page.items);
      })
      .catch((err: unknown) => {
        if (active) setError(messageOf(err, '案件列表加载失败'));
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  const count = (status: CaseStatus) => cases?.filter((item) => item.status === status).length ?? 0;
  const shown = cases?.filter((item) => filter === 'all' || item.status === filter) ?? [];

  return (
    <div className="wb-page">
      <div className="wb-page__main">
        <PageHeader
          title="案件复核"
          subtitle={lastResult
            ? '当前浏览器已有最近分析结果，保存为案件就能直接进入复核。'
            : '还没有最近的分析结果，可以先用内置样例生成一个案件。'}
          figures={cases ? [
            { value: cases.length, label: '个案件' },
            { value: count('new'), label: '个待复核' },
            { value: count('in_review'), label: '个复核中' },
            { value: count('closed'), label: '个已关闭' },
          ] : undefined}
        />

        <Section
          title="案件列表"
          extra={cases && cases.length > 0 ? (
            <div className="wb-seg" role="group" aria-label="按状态筛选案件">
              {FILTERS.map(({ value, label }) => (
                <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>
              ))}
            </div>
          ) : null}
        >
          {error ? (
            <div className="wb-alert wb-alert--red" role="alert">
              <strong>案件列表没有加载出来</strong>
              <p>{error}</p>
              <button type="button" className="wb-btn wb-btn--small" onClick={() => setAttempt(attempt + 1)}>重试</button>
            </div>
          ) : null}
          {!cases && !error ? <p className="wb-note" role="status">正在加载案件列表</p> : null}
          {cases?.length === 0 ? (
            <EmptyState title="暂无案件">
              {lastResult ? '把最近一次分析保存成案件，它就会出现在这里。' : '用样例生成一个案件，它就会出现在这里。'}
            </EmptyState>
          ) : null}
          {shown.length > 0 ? <CaseTable cases={shown} /> : null}
          {cases && cases.length > 0 && shown.length === 0 ? (
            <p className="wb-note" role="status">{`没有「${FILTERS.find((item) => item.value === filter)?.label}」的案件。`}</p>
          ) : null}
        </Section>
      </div>

      <aside className="wb-page__side review-side" aria-label="生成复核案件">
        <div className="wb-actions">
          <button
            type="button"
            className="wb-btn wb-btn--fill"
            disabled={creation.busy}
            aria-busy={creation.busy}
            onClick={() => (lastResult ? creation.saveLatest(lastResult) : creation.createDemo())}
          >
            {lastResult
              ? (creation.busy ? '正在保存案件' : '保存并进入复核')
              : (creation.busy ? '正在分析样例' : '用样例生成案件')}
          </button>
          {lastResult ? null : <Link className="wb-btn" to="/import">前往情报导入</Link>}
          {creation.error ? (
            <div className="wb-alert wb-alert--red" role="alert">
              <strong>案件没有生成</strong>
              <p>{creation.error}</p>
            </div>
          ) : null}
          <p className="wb-note">
            {lastResult ? '保存后自动进入案件复核，逐条执行通过、驳回和留痕。' : '先分析内置样例，再存成案件并自动打开。'}
          </p>
        </div>

        {lastResult ? <LatestPreview result={lastResult} /> : (
          <Section title="样例案件" size="small">
            <ul className="wb-figures">
              <li><b>{DEMO_INTEL.length}</b>条内置样例</li>
              <li><b>3</b>类内容可复核</li>
            </ul>
            <p className="wb-note">风险、实体和关系都能逐条复核。</p>
          </Section>
        )}

        <Section title="复核时可以做什么" size="small" label="案件复核能力">
          <dl className="wb-kv">
            {CAPABILITIES.map((item) => (
              <div key={item.label} className="review-can">
                <dt>{item.label}</dt>
                <dd>{item.description}</dd>
              </div>
            ))}
          </dl>
          <MoreEntrances />
        </Section>
      </aside>

      <StepPager prev={{ to: '/dashboard', label: '分析看板' }} />
    </div>
  );
}

export default CaseList;
