import { describe, expect, it } from 'vitest';
import { buildGroups } from './groups';
import type { MapRelation } from './layout';

const rel = (source: string, target: string): MapRelation => ({
  id: `${source}-${target}`,
  source,
  target,
  type: 'lures_to',
});

describe('buildGroups', () => {
  it('uses the best connected entity as the centre', () => {
    const [group, ...rest] = buildGroups([rel('a', 'hub'), rel('b', 'hub'), rel('c', 'hub')], 7);
    expect(rest).toEqual([]);
    expect(group.center).toBe('hub');
    expect(group.arms.map((arm) => arm.map((hop) => hop.entityId))).toEqual([['a'], ['b'], ['c']]);
  });

  it('keeps a chain on one line', () => {
    const [group, ...rest] = buildGroups([rel('a', 'b'), rel('b', 'c'), rel('c', 'd')], 7);
    expect(rest).toEqual([]);
    expect(group.center).toBe('b');
    expect(group.arms.map((arm) => arm.map((hop) => hop.entityId))).toEqual([['a'], ['c', 'd']]);
  });

  it('splits a chain that is longer than one row without losing a relation', () => {
    const chain = Array.from({ length: 12 }, (_, i) => rel(`n${i}`, `n${i + 1}`));
    const groups = buildGroups(chain, 5);
    expect(groups.length).toBeGreaterThan(1);
    expect(
      groups
        .flatMap((group) => group.arms.flat())
        .map((hop) => hop.relation.id)
        .sort(),
    ).toEqual(chain.map((relation) => relation.id).sort());
  });

  it('draws every relation of a loop or a many-to-many knot exactly once', () => {
    const loop = [rel('a', 'b'), rel('b', 'c'), rel('c', 'a')];
    const knot = ['x', 'y', 'z'].flatMap((from) => ['p', 'q', 'r'].map((to) => rel(from, to)));
    for (const relations of [loop, knot]) {
      const ids = buildGroups(relations, 7)
        .flatMap((group) => group.arms.flat())
        .map((hop) => hop.relation.id);
      expect(ids.sort()).toEqual(relations.map((relation) => relation.id).sort());
    }
  });

  it('accepts a relation from an entity to itself', () => {
    expect(buildGroups([rel('a', 'a')], 7).flatMap((group) => group.arms.flat())).toHaveLength(1);
  });
});
