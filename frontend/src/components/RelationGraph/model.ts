import type { Entity, Relation, RiskFinding, RiskLevel } from '../../../../contracts/generated/types';
import type { AnalysisRunResult } from '../../api/analyze';
import { riskTypeLabel, RISK_LEVEL_META } from '../../constants/colors';
import { entityName, entityTypeLabel, isBlankValue } from '../../constants/entities';
import { sourceNumber, type WithTimes } from '../SourceStrip/quotes';
import type { MapSource } from './layout';

/** 分析结果里和图谱有关的部分 */
export type MapData = Pick<AnalysisRunResult, 'cleanIntels' | 'entities' | 'relations' | 'evidenceItems' | 'riskFindings'> & WithTimes;

/** 等级的先后，数字大的更要紧 */
export const LEVEL_RANK: Record<RiskLevel, number> = { high: 3, medium: 2, low: 1 };

/** 高危在前，同级按置信度从高到低。 */
export function rankFindings(findings: RiskFinding[]): RiskFinding[] {
  return [...findings].sort((a, b) => (LEVEL_RANK[b.riskLevel] ?? 0) - (LEVEL_RANK[a.riskLevel] ?? 0) || b.confidence - a.confidence);
}

/** 每个实体的风险等级 = 引用了它的证据的那些结论里，最高的一级。没有结论引用就不在表里。 */
export function entityRisks({ entities, riskFindings }: Pick<MapData, 'entities' | 'riskFindings'>): Map<string, RiskLevel> {
  const byEvidence = new Map<string, RiskLevel>();
  const raise = (map: Map<string, RiskLevel>, id: string, level: RiskLevel) => {
    if ((LEVEL_RANK[level] ?? 0) > (LEVEL_RANK[map.get(id) as RiskLevel] ?? 0)) map.set(id, level);
  };
  for (const finding of riskFindings) for (const id of finding.evidenceIds) raise(byEvidence, id, finding.riskLevel);

  const risks = new Map<string, RiskLevel>();
  for (const entity of entities) {
    for (const id of entity.evidenceIds) {
      const level = byEvidence.get(id);
      if (level) raise(risks, entity.id, level);
    }
  }
  return risks;
}

export interface EntityFacts {
  id: string;
  /** 全打码的值只剩星号，要带上类型才认得出：链接 **** */
  name: string;
  /** 名称下面的小字：账号 95% */
  meta: string;
  typeLabel: string;
  risk?: RiskLevel;
  /** 出自哪几条材料，编号从小到大 */
  numbers: number[];
  relations: Relation[];
  entity?: Entity;
}

export interface MapModel {
  data: MapData;
  /** 关系提到、但实体列表里没有的，也在里面，名称就是它的编号 */
  entities: Map<string, EntityFacts>;
  /** 每条关系画在哪条材料下面。0 = 找不到出处 */
  homeOf: Map<string, number>;
  relationNumbers: Map<string, number[]>;
  findingNumbers: Map<string, number[]>;
}

/** 「材料 4、17、18 等 7 条」，太多时只写前几条。 */
export function sourceList(numbers: number[]): string {
  if (numbers.length === 0) return '没有出处';
  if (numbers.length <= 4) return `材料 ${numbers.join('、')}`;
  return `材料 ${numbers.slice(0, 3).join('、')} 等 ${numbers.length} 条`;
}

export function percent(value: number): string {
  return Number.isFinite(value) ? `${Math.round(value * 100)}%` : '—';
}

export function buildModel(data: MapData): MapModel {
  const evidenceNumber = new Map(data.evidenceItems.map((item) => [item.id, sourceNumber(data, item.sourceIntelId)]));
  const numbersOf = (evidenceIds: string[]) =>
    [...new Set(evidenceIds.map((id) => evidenceNumber.get(id) ?? 0))].filter(Boolean).sort((a, b) => a - b);

  const risks = entityRisks(data);
  const entities = new Map<string, EntityFacts>();
  for (const entity of data.entities) {
    const typeLabel = entityTypeLabel(entity.type);
    entities.set(entity.id, {
      id: entity.id,
      name: entityName(entity),
      meta: `${isBlankValue(entity.valueMasked) ? '置信度' : typeLabel} ${percent(entity.confidence)}`,
      typeLabel,
      risk: risks.get(entity.id),
      numbers: numbersOf(entity.evidenceIds),
      relations: [],
      entity,
    });
  }

  const homeOf = new Map<string, number>();
  const relationNumbers = new Map<string, number[]>();
  for (const relation of data.relations) {
    const ends = [relation.sourceEntityId, relation.targetEntityId].map((id) => {
      if (!entities.has(id)) entities.set(id, { id, name: id, meta: '缺失', typeLabel: '缺失', numbers: [], relations: [] });
      return entities.get(id)!;
    });
    for (const end of new Set(ends)) end.relations.push(relation);

    const cited = numbersOf(relation.evidenceIds);
    relationNumbers.set(relation.id, cited);
    // 优先画在两头都出现过的材料下面
    const shared = (cited.length > 0 ? cited : ends[0].numbers).find((n) => ends.every((end) => end.numbers.includes(n)));
    homeOf.set(relation.id, shared ?? cited[0] ?? ends[0].numbers[0] ?? ends[1].numbers[0] ?? 0);
  }
  const findingNumbers = new Map(data.riskFindings.map((finding) => [finding.id, numbersOf(finding.evidenceIds)]));
  return { data, entities, homeOf, relationNumbers, findingNumbers };
}

/* ---------- 筛选 ---------- */

export interface MapFilter {
  query: string;
  types: string[];
  relationTypes: string[];
  /** 按消息的时间筛。两头都可以空着，空着就是不限 */
  timeRange: [string, string] | null;
  /** 没有关系的实体也画出来 */
  showLoose: boolean;
}

export function isFiltering({ query, types, relationTypes, timeRange }: MapFilter): boolean {
  return query.trim() !== '' || types.length > 0 || relationTypes.length > 0 || timeRange !== null;
}

/**
 * 按筛选条件挑出要画的材料、关系和实体。
 * 没有筛选时每条材料都在；筛选时只留下有内容的材料。
 */
export function selectSources(model: MapModel, filter: MapFilter): MapSource[] {
  const { data, entities, homeOf, relationNumbers } = model;
  const filtering = isFiltering(filter);
  const query = filter.query.trim().toLowerCase();

  let inTime = (evidenceIds: string[]) => evidenceIds.length >= 0;
  if (filter.timeRange) {
    const [from, to] = filter.timeRange;
    const start = from ? Date.parse(from) : -Infinity;
    const end = to ? Date.parse(to) : Infinity;
    const inRange = new Set(data.evidenceItems
      .filter((item) => {
        const time = Date.parse(data.messageTimes?.[sourceNumber(data, item.sourceIntelId) - 1] ?? '');
        return time >= start && time <= end;
      })
      .map((item) => item.id));
    inTime = (evidenceIds) => evidenceIds.some((id) => inRange.has(id));
  }
  const matches = (id: string) => {
    const facts = entities.get(id)!;
    return (filter.types.length === 0 || filter.types.includes(facts.entity?.type ?? '')) && facts.name.toLowerCase().includes(query);
  };

  const sources = new Map<number, MapSource & { loose: string[] }>();
  const at = (number: number) => {
    if (!sources.has(number)) sources.set(number, { number, relations: [], loose: [] });
    return sources.get(number)!;
  };
  if (!filtering) data.cleanIntels.forEach((_, i) => at(i + 1));

  for (const relation of data.relations) {
    const { id, sourceEntityId: source, targetEntityId: target, relationType: type } = relation;
    if (filter.relationTypes.length > 0 && !filter.relationTypes.includes(type)) continue;
    if (!inTime(relation.evidenceIds) || !(matches(source) || matches(target))) continue;
    at(homeOf.get(id)!).relations.push({ id, source, target, type });
  }

  // 按类型筛选或搜索时，没有关系的实体也是要找的东西
  if (filter.relationTypes.length === 0 && (filter.showLoose || query || filter.types.length > 0)) {
    for (const facts of entities.values()) {
      if (facts.relations.length > 0 || !matches(facts.id) || !inTime(facts.entity?.evidenceIds ?? [])) continue;
      at(facts.numbers[0] ?? 0).loose.push(facts.id);
    }
  }

  for (const source of sources.values()) {
    if (source.number === 0 || source.relations.length > 0 || source.loose.length > 0) continue;
    const elsewhere = data.relations.find((relation) => relationNumbers.get(relation.id)!.includes(source.number));
    const hasEntity = [...entities.values()].some((facts) => facts.numbers.includes(source.number));
    source.note = elsewhere ? `关系见材料 ${homeOf.get(elsewhere.id)}` : hasEntity ? '没有连出关系' : '没有抽出实体';
  }
  // 找不到出处的排在最后
  return [...sources.values()].sort((a, b) => (a.number || Infinity) - (b.number || Infinity));
}

/** 「高危，95%」 */
export function findingGrade(finding: RiskFinding): string {
  return `${RISK_LEVEL_META[finding.riskLevel]?.label ?? '未评级'}，${percent(finding.confidence)}`;
}

export function findingLabel(finding: RiskFinding): string {
  return `${riskTypeLabel(finding.riskType)}，${findingGrade(finding)}`;
}
