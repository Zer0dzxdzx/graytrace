import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { AnalysisRunResult } from '../../api/analyze';
import {
  CaseApiError,
  getCase,
  updateReviewDecisions,
  type AnalysisCase,
  type ReviewDecision,
  type ReviewDecisionValue,
} from '../../api/cases';
import EmptyState from '../../components/EmptyState';
import Fold from '../../components/Fold';
import { ArrowIcon, RelationTag, RiskLevelTag } from '../../components/Marks';
import { useChanged } from '../../components/Marks/motion';
import PageHeader, { type Figure } from '../../components/PageHeader';
import { findingLabel, percent, rankFindings } from '../../components/RelationGraph/model';
import Section from '../../components/Section';
import SourceStrip from '../../components/SourceStrip';
import { quotesFor, sourceNumber } from '../../components/SourceStrip/quotes';
import StepPager from '../../components/StepPager';
import { relationMeta, riskTypeLabel } from '../../constants/colors';
import { entityName, entityTypeLabel } from '../../constants/entities';
import { keepAmounts } from '../../utils/amounts';
import { messageOf } from '../../utils/errors';
import { evidenceTypeLabel, excerptEdges } from '../Report/reportDisplay';
import CaseTitle from './CaseTitle';
import { caseStatusLabel, decisionLabel } from './labels';
import MoreEntrances from './MoreEntrances';
import Pages from './Pages';
import ReviewTable, { type ReviewItem, type SaveState } from './ReviewTable';
import { completeSnapshot } from './snapshot';
import { useCreateCase } from './useCreateCase';

const TITLE = '案件复核';
const EVIDENCE_PAGE_SIZE = 8;

type DecisionFilter = 'all' | 'pending' | 'approved' | 'rejected';

const FILTERS: Array<{ value: DecisionFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'pending', label: '待复核' },
  { value: 'approved', label: '已通过' },
  { value: 'rejected', label: '已驳回' },
];

function riskItems(data: AnalysisRunResult): ReviewItem[] {
  return rankFindings(data.riskFindings).map((risk) => ({
    key: `risk:${risk.id}`,
    type: 'risk',
    id: risk.id,
    label: riskTypeLabel(risk.riskType),
    name: riskTypeLabel(risk.riskType),
    kind: <RiskLevelTag level={risk.riskLevel} />,
    confidence: risk.confidence,
    evidenceIds: risk.evidenceIds ?? [],
    why: <b>{findingLabel(risk)}</b>,
  }));
}

function entityItems(data: AnalysisRunResult): ReviewItem[] {
  return data.entities.map((entity) => ({
    key: `entity:${entity.id}`,
    type: 'entity',
    id: entity.id,
    label: entityName(entity),
    name: entityName(entity),
    kind: entityTypeLabel(entity.type),
    confidence: entity.confidence,
    evidenceIds: entity.evidenceIds ?? [],
    phrases: [entity.valueMasked],
    why: <><b>{keepAmounts(entityName(entity))}</b>{` ${entityTypeLabel(entity.type)}，${percent(entity.confidence)}`}</>,
  }));
}

function relationItems(data: AnalysisRunResult): ReviewItem[] {
  const byId = new Map(data.entities.map((entity) => [entity.id, entity]));
  return data.relations.map((relation) => {
    const ends = [relation.sourceEntityId, relation.targetEntityId];
    // 实体列表里没有的，只能写它的编号
    const [source, target] = ends.map((id) => (byId.has(id) ? entityName(byId.get(id)!) : id));
    return {
      key: `relation:${relation.id}`,
      type: 'relation',
      id: relation.id,
      label: `${source} → ${target}`,
      name: (
        <span className="review-ends">
          <span>{source}</span>
          <ArrowIcon size={14} />
          <span className="visually-hidden"> → </span>
          <span>{target}</span>
        </span>
      ),
      kind: <RelationTag type={relation.relationType} />,
      confidence: relation.confidence,
      evidenceIds: relation.evidenceIds ?? [],
      phrases: ends.map((id) => byId.get(id)?.valueMasked ?? ''),
      why: <><b>{keepAmounts(source)}</b> {relationMeta(relation.relationType).label} <b>{keepAmounts(target)}</b>{`，${percent(relation.confidence)}`}</>,
    };
  });
}

function EvidenceList({ data, quotes }: { data: AnalysisRunResult; quotes: Map<string, string> }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const items = data.evidenceItems.slice((page - 1) * EVIDENCE_PAGE_SIZE, page * EVIDENCE_PAGE_SIZE);
  return (
    <Section
      title={`证据明细（${data.evidenceItems.length} 条）`}
      extra={data.evidenceItems.length > 0 ? (
        <button type="button" className="wb-btn wb-btn--small" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? '收起证据明细' : '展开证据明细'}
        </button>
      ) : null}
    >
      {data.evidenceItems.length === 0 ? <p className="wb-note">这个案件没有证据摘录。</p> : null}
      <Fold open={open}>
        <table className="wb-table review-evidence">
          <thead>
            <tr>
              <th>来源</th>
              <th>摘录</th>
              <th>类型</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const number = sourceNumber(data, item.sourceIntelId);
              return (
                <tr key={item.id}>
                  <td>{number ? `材料 ${number}` : item.sourceIntelId}</td>
                  <td>{quotes.get(item.id)}</td>
                  <td>{evidenceTypeLabel(item.evidenceType)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <Pages current={page} total={data.evidenceItems.length} pageSize={EVIDENCE_PAGE_SIZE} onChange={setPage} />
      </Fold>
    </Section>
  );
}

/** 复核结果的条数。变了就换一下，看得出是刚才那一下改的 */
function Total({ count }: { count: number }) {
  const changed = useChanged(count);
  return <dd key={count} className={changed ? 'review-summary__new' : undefined}>{`${count} 条`}</dd>;
}

function Workspace({ caseData, onSaved }: { caseData: AnalysisCase; onSaved: (next: AnalysisCase) => void }) {
  const navigate = useNavigate();
  const [filter, setFilter] = useState<DecisionFilter>('all');
  const [picked, setPicked] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [save, setSave] = useState<SaveState | null>(null);
  /** 存好了哪一条，念给读屏软件听。看得见的回答是那一行和上面的条数 */
  const [saved, setSaved] = useState('');
  const filterBar = useRef<HTMLDivElement>(null);
  const refocus = useRef<{ list: Element | null; row: number } | null>(null);

  const data = useMemo(() => completeSnapshot(caseData.analysisSnapshot), [caseData.analysisSnapshot]);
  const risks = useMemo(() => riskItems(data), [data]);
  const entities = useMemo(() => entityItems(data), [data]);
  const relations = useMemo(() => relationItems(data), [data]);
  const quoteById = useMemo(() => new Map(data.evidenceItems.map((item) => {
    const [before, after] = excerptEdges(data, item);
    return [item.id, item.quoteMasked && `${before}${item.quoteMasked}${after}`];
  })), [data]);
  const all = [...risks, ...entities, ...relations];

  const records = caseData.reviewDecisions ?? [];
  const decisions = new Map(records.map((item) => [`${item.targetType}:${item.targetId}`, item]));

  const tally = new Map<string, number>([['approved', 0], ['rejected', 0], ['pending', 0]]);
  for (const item of all) {
    const decision = decisions.get(item.key)?.decision ?? 'pending';
    tally.set(decision, (tally.get(decision) ?? 0) + 1);
  }

  const visible = (items: ReviewItem[]) => items.filter((item) => {
    const decision = decisions.get(item.key)?.decision;
    return filter === 'all' || (filter === 'pending' ? !decision : decision === filter);
  });

  // 一进来先显示最要紧那条风险的原文；没有风险就等用户自己选
  const current = all.find((item) => item.key === picked) ?? risks[0];
  const quotes = useMemo(() => (current ? quotesFor(data, current.evidenceIds, current.phrases) : []), [data, current]);

  // 在「待复核」里处理完一条，它会离开列表。焦点接到顶上来的那一条，键盘才能接着往下做
  useEffect(() => {
    const target = refocus.current;
    if (!target) return;
    refocus.current = null;
    if (document.activeElement && document.activeElement !== document.body) return;
    const rows = target.list?.isConnected ? target.list.querySelectorAll<HTMLElement>('.review-table__act button') : [];
    const next = rows[Math.min(target.row * 2, rows.length - 2)] ?? filterBar.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    next?.focus({ preventScroll: true });
  });

  async function decide(item: ReviewItem, decision: ReviewDecisionValue) {
    if (save && !save.error) return;
    const row = document.activeElement?.closest('tr');
    setSave({ key: item.key, decision });
    setSaved('');
    try {
      // 换一个决定，不能把之前写的备注和修正值冲掉
      const previous = decisions.get(item.key);
      const next: ReviewDecision[] = [
        ...records.filter((record) => record !== previous),
        { targetType: item.type, targetId: item.id, decision, note: previous?.note ?? '', correctedValueMasked: previous?.correctedValueMasked },
      ];
      const updated = await updateReviewDecisions(caseData.id, next);
      if (row?.parentElement) {
        refocus.current = { list: row.closest('section'), row: Array.from(row.parentElement.children).indexOf(row) };
      }
      onSaved(updated);
      setSave(null);
      setSaved(`已保存复核决策：${item.label} ${decisionLabel(decision)}`);
    } catch (err: unknown) {
      setSave({ key: item.key, decision, error: messageOf(err, '复核决策保存失败') });
    }
  }

  function pick(key: string) {
    setPicked(key);
    setOpen(true);
  }

  const figures: Figure[] = [
    { value: entities.length, label: '个实体' },
    { value: risks.length, label: '条风险结论' },
    { value: relations.length, label: '条关系' },
    { value: records.length, label: '条复核记录' },
  ];
  const reportId = caseData.analysisSnapshot.report?.id;
  const table = { data, decisions, pickedKey: current?.key, save, onPick: pick, onDecide: decide };
  const emptyText = (noun: string) => (filter === 'all' ? `这个案件没有${noun}。` : `没有「${FILTERS.find((item) => item.value === filter)?.label}」的${noun}。`);

  return (
    <>
      <PageHeader
        title={<CaseTitle title={caseData.title} />}
        subtitle="人工确认实体、风险和关系，保留证据绑定与复核决策。"
        figures={figures}
        extra={reportId ? (
          <button
            type="button"
            className="wb-btn wb-btn--fill review-export"
            onClick={() => navigate(`/report/${reportId}`, {
              state: { analysisSnapshot: caseData.analysisSnapshot, reviewDecisions: records, caseId: caseData.id },
            })}
          >
            导出复核报告
          </button>
        ) : null}
      />

      <Section
        title="复核摘要"
        note={`风险、实体和关系一起算，共 ${risks.length + entities.length + relations.length} 条。每次通过或驳回都会写入复核记录。`}
        extra={
          <div ref={filterBar} className="wb-seg" role="group" aria-label="按复核结果筛选">
            {FILTERS.map(({ value, label }) => (
              <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>
            ))}
          </div>
        }
      >
        <dl className="review-summary">
          <div>
            <dt>案件状态</dt>
            <dd>{caseStatusLabel(caseData.status)}</dd>
          </div>
          {[...tally].map(([decision, total]) => (
            <div key={decision}>
              <dt>{decision === 'pending' ? '待复核' : decisionLabel(decision)}</dt>
              <Total count={total} />
            </div>
          ))}
        </dl>
        <p className="visually-hidden" aria-live="polite">{saved}</p>
      </Section>

      <ReviewTable {...table} title="风险复核" noun="风险" nameHead="风险类型" kindHead="等级" items={visible(risks)} empty={emptyText('风险')} />
      {data.evidenceItems.length > 0 ? (
        <SourceStrip
          quotes={quotes}
          why={current?.why}
          open={open}
          onClose={() => setOpen(false)}
          empty={current ? '选中的内容没有可核对的原文。' : '选一个实体或一条关系，这里显示它的原文。'}
        />
      ) : null}
      <ReviewTable {...table} title="实体复核" noun="实体" nameHead="实体" kindHead="类型" items={visible(entities)} empty={emptyText('实体')} />
      <ReviewTable {...table} title="关系复核" noun="关系" nameHead="关系" kindHead="类型" items={visible(relations)} empty={emptyText('关系')} />
      <EvidenceList data={data} quotes={quoteById} />
    </>
  );
}

function CaseDetail({ caseId }: { caseId: string }) {
  const [caseData, setCaseData] = useState<AnalysisCase | null>(null);
  const [error, setError] = useState<{ message: string; status?: number } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const creation = useCreateCase();

  useEffect(() => {
    let active = true;
    setError(null);
    getCase(caseId)
      .then((data) => {
        if (active) setCaseData(data);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError({
          message: messageOf(err, '案件加载失败'),
          status: err instanceof CaseApiError ? err.status : undefined,
        });
      });
    return () => {
      active = false;
    };
  }, [caseId, attempt]);

  const pager = <StepPager prev={{ to: '/review', label: '案件列表' }} />;

  if (caseData) {
    return (
      <>
        <Workspace caseData={caseData} onSaved={setCaseData} />
        {pager}
      </>
    );
  }

  return (
    <>
      <PageHeader title={TITLE} />
      <div className="review-blank">
        {!error ? <p className="wb-note" role="status">正在加载案件</p> : null}
        {/* 地址里的编号不对，不是系统出错，所以用空状态，不用红色提示 */}
        {error?.status === 404 ? (
          <EmptyState
            title="找不到该复核案件"
            actions={
              <>
                <button type="button" className="wb-btn wb-btn--fill" disabled={creation.busy} aria-busy={creation.busy} onClick={creation.createDemo}>
                  {creation.busy ? '正在分析样例' : '用样例生成案件'}
                </button>
                <MoreEntrances />
              </>
            }
          >
            案件编号 <code className="wb-code">{caseId}</code> 不存在或已被删除。请从下方入口重新选择，或用内置样例生成一个案件。
          </EmptyState>
        ) : null}
        {error && error.status !== 404 ? (
          <div className="wb-alert wb-alert--red" role="alert">
            <strong>案件没有加载出来</strong>
            <p>{error.message}</p>
            <button type="button" className="wb-btn wb-btn--small" onClick={() => setAttempt(attempt + 1)}>重试</button>
          </div>
        ) : null}
        {creation.error ? (
          <div className="wb-alert wb-alert--red" role="alert">
            <strong>案件没有生成</strong>
            <p>{creation.error}</p>
          </div>
        ) : null}
      </div>
      {pager}
    </>
  );
}

export default CaseDetail;
