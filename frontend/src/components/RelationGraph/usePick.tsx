import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Relation, RiskFinding } from '../../../../contracts/generated/types';
import type { AnalysisRunResult } from '../../api/analyze';
import { relationMeta, RISK_LEVEL_META } from '../../constants/colors';
import { useGraphStore } from '../../store/graphStore';
import { keepAmounts } from '../../utils/amounts';
import { getFeatureSignal } from '../../utils/featureSignals';
import { isCountOnly, reportChapters, withoutRuleNote } from '../../utils/report';
import { quotesFor, sourceNumber, type SourceQuote, type WithTimes } from '../SourceStrip/quotes';
import { useWithTimes } from '../SourceStrip/useWithTimes';
import { buildModel, findingLabel, percent, rankFindings, type EntityFacts, type MapModel } from './model';

export type PickKind = 'finding' | 'entity' | 'relation' | 'source' | 'section';

export interface Pick {
  kind: PickKind;
  /** 材料用编号，报告章节用 section-001，其余用自己的 id */
  id: string;
}

/** 选中一项以后，页面上各处要用到的东西 */
export interface PickView extends Pick {
  quotes: SourceQuote[];
  why: ReactNode;
  /** 图上要变蓝的材料 */
  numbers: Set<number>;
  /** 图上要圈出来的实体 */
  entityIds: Set<string>;
}

type Result = AnalysisRunResult & WithTimes;

/**
 * 报告里写到这条结论的那一段。结论本身没有文字，靠共同引用的证据对上；整批的总述什么都引用，所以对上的一样多时取引用少的那段。
 * 只报数目的固定句子不算。类型和等级前面已经写了，规则写的那句开头就不再重复。
 */
export function findingText(data: AnalysisRunResult, finding: RiskFinding): string {
  const wanted = new Set(finding.evidenceIds);
  let best = '';
  let most = 0;
  let fewest = 0;
  for (const { body, evidenceIds } of data.report?.sections ?? []) {
    if (isCountOnly(body)) continue;
    const cited = evidenceIds ?? [];
    const shared = cited.filter((id) => wanted.has(id)).length;
    if (shared > most || (shared > 0 && shared === most && cited.length < fewest)) [best, most, fewest] = [body, shared, cited.length];
  }
  return withoutRuleNote(best).replace(/^判为[^，。]+，[^，。]+，(?=相关原文)/, '');
}

export function relationSentence(model: MapModel, relation: Relation): string {
  const name = (id: string) => model.entities.get(id)?.name ?? id;
  return `${name(relation.sourceEntityId)} ${relationMeta(relation.relationType).label} ${name(relation.targetEntityId)}`;
}

function entityRelations(model: MapModel, facts: EntityFacts): string {
  if (facts.relations.length === 0) return '没有连出关系。';
  return `${facts.relations.map((relation) => `${relationSentence(model, relation)}，${percent(relation.confidence)}`).join('；')}。`;
}

function sourceQuotes(data: Result, number: number): SourceQuote[] {
  const intel = data.cleanIntels[number - 1];
  if (!intel) return [];
  const evidenceIds = data.evidenceItems.filter((item) => sourceNumber(data, item.sourceIntelId) === number).map((item) => item.id);
  const quotes = quotesFor(data, evidenceIds);
  // 没有抽出证据的材料也能看原文
  return quotes.length > 0 ? quotes.slice(0, 1) : [{ key: intel.id, label: `材料 ${number}`, text: intel.cleanTextMasked, marks: [], time: data.messageTimes?.[number - 1] }];
}

function describe(model: MapModel, data: Result, { kind, id }: Pick): Omit<PickView, 'numbers'> & { numbers?: number[] } | null {
  const findingWhy = (finding: RiskFinding) => <><b>{findingLabel(finding)}。</b>{keepAmounts(findingText(data, finding))}</>;

  if (kind === 'finding') {
    const finding = data.riskFindings.find((item) => item.id === id);
    return finding ? { kind, id, quotes: quotesFor(data, finding.evidenceIds), why: findingWhy(finding), entityIds: new Set() } : null;
  }

  if (kind === 'entity') {
    const facts = model.entities.get(id);
    if (!facts) return null;
    const { entity } = facts;
    if (!entity) return { kind, id, quotes: [], why: <b>{id}：关系里提到了它，但实体列表里没有。</b>, entityIds: new Set([id]) };
    const signal = getFeatureSignal(entity);
    const level = facts.risk ? `，${RISK_LEVEL_META[facts.risk].label}` : '';
    return {
      kind,
      id,
      quotes: quotesFor(data, entity.evidenceIds, [entity.valueMasked]),
      why: (
        <>
          <b>{keepAmounts(`${facts.name}，${facts.typeLabel}${level}，${percent(entity.confidence)}。`)}</b>
          {keepAmounts(entityRelations(model, facts))}
          {signal ? <span className="graph-why">{signal}</span> : null}
          {data.report ? <span className="graph-why"><Link to={`/report/${data.report.id}#entity-${id}`}>在报告中查看</Link></span> : null}
        </>
      ),
      entityIds: new Set([id]),
    };
  }

  if (kind === 'relation') {
    const relation = data.relations.find((item) => item.id === id);
    if (!relation) return null;
    const ends = [relation.sourceEntityId, relation.targetEntityId];
    return {
      kind,
      id,
      quotes: quotesFor(data, relation.evidenceIds, ends.map((end) => model.entities.get(end)?.entity?.valueMasked ?? '')),
      why: <b>{keepAmounts(`${relationSentence(model, relation)}，${percent(relation.confidence)}。`)}</b>,
      entityIds: new Set(ends),
    };
  }

  if (kind === 'source') {
    const number = Number(id);
    if (number === 0) return { kind, id, quotes: [], why: '这些关系没有可核对的证据。', entityIds: new Set(), numbers: [0] };
    const quotes = sourceQuotes(data, number);
    if (quotes.length === 0) return null;
    const cited = new Set(data.evidenceItems.filter((item) => sourceNumber(data, item.sourceIntelId) === number).map((item) => item.id));
    const findings = rankFindings(data.riskFindings).filter((finding) => finding.evidenceIds.some((evidenceId) => cited.has(evidenceId)));
    return { kind, id, quotes, why: findings[0] ? findingWhy(findings[0]) : '没有风险结论引用这条材料。', entityIds: new Set(), numbers: [number] };
  }

  const chapter = reportChapters(data, data.report?.sections ?? []).find((item) => item.id === id);
  if (!chapter) return null;
  const { label, title, section } = chapter;
  const cited = new Set(section.evidenceIds ?? []);
  return {
    kind,
    id,
    quotes: quotesFor(data, [...cited]),
    why: <><b>{`报告里的「${label} ${title}」。`}</b>{keepAmounts(section.body)}</>,
    entityIds: new Set(data.entities.filter((entity) => entity.evidenceIds.some((evidenceId) => cited.has(evidenceId))).map((entity) => entity.id)),
  };
}

/**
 * 一页里只有一个「当前选中」，图谱、结论、实体表和原文条都看它。
 * 选中的实体放在 graphStore，换页也留着；其余的只在这一页有效。都没选时默认是最要紧的那条结论。
 */
export function usePick(result: AnalysisRunResult) {
  const data = useWithTimes(result);
  const model = useMemo(() => buildModel(data), [data]);
  const selectedEntityId = useGraphStore((s) => s.selectedEntityId);
  const selectEntity = useGraphStore((s) => s.selectEntity);
  const setPinnedEntityIds = useGraphStore((s) => s.setPinnedEntityIds);
  const [local, setLocal] = useState<Pick | null>(null);
  const [open, setOpen] = useState(false);

  const view = useMemo((): PickView | null => {
    const candidates: Array<Pick | null> = [local, selectedEntityId ? { kind: 'entity', id: selectedEntityId } : null];
    const first = rankFindings(data.riskFindings)[0];
    if (first) candidates.push({ kind: 'finding', id: first.id });
    else if (data.cleanIntels.length > 0) candidates.push({ kind: 'source', id: '1' });

    for (const candidate of candidates) {
      const found = candidate && describe(model, data, candidate);
      if (!found) continue;
      const numbers = found.numbers ?? found.quotes.map((quote) => sourceNumber(data, quote.key));
      return { ...found, numbers: new Set(numbers) };
    }
    return null;
  }, [data, local, model, selectedEntityId]);

  /** 用户点选。手机上原文会从底部升起 */
  const pick = useCallback((kind: PickKind, id: string) => {
    setLocal(kind === 'entity' ? null : { kind, id });
    selectEntity(kind === 'entity' ? id : null);
    setPinnedEntityIds([]);
    setOpen(true);
  }, [selectEntity, setPinnedEntityIds]);

  const clear = useCallback(() => {
    setLocal(null);
    selectEntity(null);
    setPinnedEntityIds([]);
    setOpen(false);
  }, [selectEntity, setPinnedEntityIds]);

  /** 从报告跳过来：圈出这一章涉及的实体，不弹出面板 */
  const showSection = useCallback((id: string) => setLocal({ kind: 'section', id }), []);
  const close = useCallback(() => setOpen(false), []);

  return { model, view, open, pick, clear, close, showSection };
}

/** 列表和表格用：选中的是不是这一类里的哪一项 */
export function pickedId(view: PickView | null, kind: PickKind): string | null {
  return view?.kind === kind ? view.id : null;
}
