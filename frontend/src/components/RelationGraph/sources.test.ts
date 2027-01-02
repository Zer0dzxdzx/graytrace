import { describe, expect, it } from 'vitest';
import { buildCase } from '../../case/buildCase';
import { caseOf, WITH_FAILED } from '../../case/fixtures';
import { SAMPLE, viewOf } from './fixtures';
import { drawnEntities, mapSources } from './sources';

const drawnUnder = (data: Parameters<typeof viewOf>[0]) =>
  mapSources(viewOf(data)).map(({ relations }) => relations.map(({ id }) => id));

describe('mapSources', () => {
  it('draws each relation once, under the message it was found in', () => {
    expect(drawnUnder({})).toEqual([['r-1', 'r-2'], [], ['r-3']]);
  });

  it('prefers the message where both ends were seen', () => {
    const relation = { ...SAMPLE.relations[2], evidenceIds: ['ev-1', 'ev-3'] };
    expect(drawnUnder({ relations: [relation] })).toEqual([[], [], ['r-3']]);
  });

  it('puts a relation without evidence under a message that has both ends', () => {
    expect(drawnUnder({ relations: [{ ...SAMPLE.relations[2], evidenceIds: [] }] })).toEqual([
      [],
      [],
      ['r-3'],
    ]);
  });

  it('says why a message has no line', () => {
    const noteOf = (data: Parameters<typeof viewOf>[0]) =>
      mapSources(viewOf(data)).map(({ note }) => note);
    expect(noteOf({})).toEqual([undefined, '没有连出关系', undefined]);
    expect(noteOf({ entities: SAMPLE.entities.filter(({ id }) => id !== 'e-4') })[1]).toBe(
      '没找到账号或群',
    );
    const repeated = { ...SAMPLE.relations[0], evidenceIds: ['ev-1', 'ev-2'] };
    expect(noteOf({ relations: [repeated] })[1]).toBe('关系见材料 1');
  });

  it('does not say it found no account in a message it never analysed', () => {
    expect(mapSources(buildCase(caseOf(WITH_FAILED))).map(({ note }) => note)).toEqual([
      '没找到账号或群',
      '没分析成',
      '没有连出关系',
    ]);
  });

  it('says where the same account is drawn when it has no line of its own', () => {
    const again = { ...SAMPLE.entities[0], evidenceIds: ['ev-1', 'ev-2'] };
    const entities = SAMPLE.entities.map((entity) => (entity.id === again.id ? again : entity));
    expect(mapSources(viewOf({ entities }))[1].note).toBe('同一个号，见材料 1');
  });

  it('leaves out a line to something that is not in the list, or that no message mentions', () => {
    const lost = { ...SAMPLE.relations[0], id: 'r-9', targetEntityId: 'nobody' };
    expect(drawnUnder({ relations: [lost] })).toEqual([[], [], []]);
    expect(
      drawnUnder({
        entities: SAMPLE.entities.map((entity) =>
          entity.id === 'e-3' ? { ...entity, evidenceIds: ['unknown'] } : entity,
        ),
      }),
    ).toEqual([['r-1'], [], ['r-3']]);
  });

  it('draws nothing when there are no messages', () => {
    expect(mapSources(viewOf({ cleanIntels: [], evidenceItems: [] }))).toEqual([]);
  });
});

describe('drawnEntities', () => {
  it('leaves out what has no line', () => {
    expect([...drawnEntities(viewOf())].sort()).toEqual(['e-1', 'e-2', 'e-3', 'e-5']);
  });
});
