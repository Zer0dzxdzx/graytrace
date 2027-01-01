import { describe, expect, it } from 'vitest';
import { NOTHING, SAMPLE } from './fixtures';
import { buildModel, entityRisks, isFiltering, rankFindings, selectSources, sourceList, type MapFilter } from './model';

const NO_FILTER: MapFilter = { query: '', types: [], relationTypes: [], timeRange: null, showLoose: false };
const model = buildModel(SAMPLE);
const select = (filter: Partial<MapFilter>, from = model) => selectSources(from, { ...NO_FILTER, ...filter });
const relationIds = (sources: ReturnType<typeof select>) => sources.flatMap((source) => source.relations.map((relation) => relation.id));

describe('rankFindings', () => {
  it('puts the higher level first even when its confidence is lower', () => {
    expect(rankFindings(SAMPLE.riskFindings).map((finding) => finding.id)).toEqual(['rf-2', 'rf-1']);
  });
});

describe('entityRisks', () => {
  it('gives an entity the highest level among the findings that cite its evidence', () => {
    const risks = entityRisks({
      entities: [{ ...SAMPLE.entities[0], evidenceIds: ['ev-2', 'ev-1'] }],
      riskFindings: SAMPLE.riskFindings,
    });
    expect(risks.get('e-1')).toBe('high');
  });

  it('gives no level to an entity that no finding cites', () => {
    expect(entityRisks(SAMPLE).has('e-5')).toBe(false);
  });
});

describe('buildModel', () => {
  it('numbers the messages an entity and a relation come from', () => {
    expect(model.entities.get('e-2')!.numbers).toEqual([1, 3]);
    expect(model.relationNumbers.get('r-3')).toEqual([3]);
    expect(model.homeOf.get('r-3')).toBe(3);
  });

  it('adds the type to a fully masked name so it can be told apart', () => {
    expect(model.entities.get('e-5')).toMatchObject({ name: '联系方式 ****', meta: '置信度 70%' });
    expect(model.entities.get('e-1')).toMatchObject({ name: 'wx_****abc', meta: '账号 92%' });
  });

  it('keeps a relation whose entity is missing from the list', () => {
    const broken = buildModel({ ...SAMPLE, relations: [{ ...SAMPLE.relations[0], targetEntityId: 'ghost' }] });
    expect(broken.entities.get('ghost')).toMatchObject({ name: 'ghost', typeLabel: '缺失' });
    expect(relationIds(select({}, broken))).toEqual(['r-1']);
  });

  it('draws a relation without evidence under the message of its entities, or last with no number', () => {
    const uncited = buildModel({
      ...SAMPLE,
      entities: [...SAMPLE.entities, { id: 'e-6', type: 'link', valueMasked: 'x', confidence: 1, evidenceIds: [] }, { id: 'e-7', type: 'link', valueMasked: 'y', confidence: 1, evidenceIds: [] }],
      relations: [
        { ...SAMPLE.relations[0], evidenceIds: [] },
        { ...SAMPLE.relations[0], id: 'r-9', sourceEntityId: 'e-6', targetEntityId: 'e-7', evidenceIds: ['unknown'] },
      ],
    });
    expect(uncited.homeOf.get('r-1')).toBe(1);
    expect(uncited.homeOf.get('r-9')).toBe(0);
    expect(select({}, uncited).map((source) => source.number)).toEqual([1, 2, 3, 0]);
  });
});

describe('selectSources', () => {
  it('returns nothing for an empty result', () => {
    expect(select({}, buildModel(NOTHING))).toEqual([]);
  });

  it('keeps every message and says why one has no line', () => {
    const sources = select({});
    expect(sources.map((source) => source.number)).toEqual([1, 2, 3]);
    expect(sources.map((source) => source.note)).toEqual([undefined, '没有连出关系', undefined]);
  });

  it('says where the relation is drawn when a message only repeats it', () => {
    const repeated = buildModel({ ...SAMPLE, relations: [{ ...SAMPLE.relations[0], evidenceIds: ['ev-1', 'ev-3'] }] });
    expect(select({}, repeated)[2].note).toBe('关系见材料 1');
  });

  it('leaves only matching relations when searching by name', () => {
    expect(relationIds(select({ query: ' WX_ ' }))).toEqual(['r-1', 'r-2']);
    expect(select({ query: 'WX_' }).map((source) => source.number)).toEqual([1]);
  });

  it('shows an entity without relations when it is what was searched for', () => {
    expect(select({ query: '纯C源' })).toMatchObject([{ number: 2, relations: [], loose: ['e-4'] }]);
  });

  it('filters by entity type and by relation type', () => {
    expect(relationIds(select({ types: ['tool'] }))).toEqual(['r-2']);
    expect(relationIds(select({ relationTypes: ['lures_to'] }))).toEqual(['r-1', 'r-3']);
    expect(relationIds(select({ types: ['tool'], relationTypes: ['lures_to'] }))).toEqual([]);
  });

  it('filters by the time the message was sent, and either end can be left open', () => {
    const timed = buildModel({ ...SAMPLE, messageTimes: ['2025-01-01T12:00:00Z', '2025-01-05T12:00:00Z', '2025-01-09T12:00:00Z'] });
    const within = (from: string, to: string) => relationIds(select({ timeRange: [from, to] }, timed));
    expect(within('2025-01-02T00:00:00Z', '2025-01-31T00:00:00Z')).toEqual(['r-3']);
    expect(within('2025-01-02T00:00:00Z', '')).toEqual(['r-3']);
    expect(within('', '2025-01-02T00:00:00Z')).toEqual(['r-1', 'r-2']);
  });

  it('adds entities without relations only when asked', () => {
    expect(select({}).flatMap((source) => source.loose ?? [])).toEqual([]);
    expect(select({ showLoose: true })[1].loose).toEqual(['e-4']);
  });

  it('knows whether any filter is on', () => {
    expect(isFiltering(NO_FILTER)).toBe(false);
    expect(isFiltering({ ...NO_FILTER, showLoose: true })).toBe(false);
    expect(isFiltering({ ...NO_FILTER, query: 'x' })).toBe(true);
  });
});

describe('sourceList', () => {
  it('shortens a long list of messages', () => {
    expect(sourceList([])).toBe('没有出处');
    expect(sourceList([2, 3])).toBe('材料 2、3');
    expect(sourceList([1, 2, 3, 4, 5])).toBe('材料 1、2、3 等 5 条');
  });
});
