import { describe, expect, it } from 'vitest';
import { buildGroups, layoutMap, type MapLayout, type MapRelation, type MapSource, type Point } from './layout';

const rel = (source: string, target: string, type = 'lures_to'): MapRelation => ({ id: `${source}-${target}`, source, target, type });
const src = (number: number, ...relations: MapRelation[]): MapSource => ({ number, relations });

/** 六条材料：一对一、一对二、一对一、没有关系、一对二、一对二 */
const SAMPLE = [
  src(1, rel('a1', 'g1')),
  src(2, rel('a2', 'g2'), rel('a2', 'l2')),
  src(3, rel('a3', 'g3')),
  src(4),
  src(5, rel('a5', 'g5'), rel('a5', 'm5')),
  src(6, rel('a6', 'g6'), rel('a6', 'l6')),
];

/** 「引流至 90%」这样的字有多宽 */
const RELATION_TEXT = 76;

function boxes({ stations, lines, labelWidth }: MapLayout) {
  const box = (key: string, x: number, width: number, top: number, bottom: number) => ({ key, left: x - width / 2, right: x + width / 2, top, bottom });
  return [
    ...stations.map(({ key, x, nameY, metaY }) => box(key, x, labelWidth, nameY - 15, metaY + 4)),
    ...lines.map(({ key, at }) => box(key, at.x, Math.min(at.room, RELATION_TEXT), at.textY - 11, at.textY + 3)),
  ];
}

/** 任何数据都要成立的几条 */
function expectReadable(sources: MapSource[], width: number) {
  const map = layoutMap(sources, width);
  const drawn = map.lines.map((line) => line.relationId).sort();
  expect(drawn).toEqual(sources.flatMap((source) => source.relations.map((relation) => relation.id)).sort());

  const all = boxes(map);
  const overlaps = all.flatMap((a, i) => all.slice(i + 1)
    .filter((b) => a.right > b.left && b.right > a.left && a.bottom > b.top && b.bottom > a.top)
    .map((b) => `${a.key} 压住 ${b.key}`));
  expect(overlaps).toEqual([]);

  const points: Point[] = [...map.stations.map(({ x, y }): Point => [x, y]), ...map.lines.flatMap((line) => line.points), ...map.trunk.flat()];
  expect(points.filter(([x, y]) => x < 0 || x > map.width + 0.01 || y < 0 || y > map.height)).toEqual([]);

  // 只能走横、竖、45 度
  const crooked = map.lines.filter((line) => line.points.slice(1).some(([x, y], i) => {
    const [dx, dy] = [Math.abs(x - line.points[i][0]), Math.abs(y - line.points[i][1])];
    return dx > 0.01 && dy > 0.01 && Math.abs(dx - dy) > 0.01;
  }));
  expect(crooked).toEqual([]);
  return map;
}

/** 固定种子的随机数据，每次都一样 */
function randomSources(count: number, seed: number): MapSource[] {
  let state = seed;
  const next = (limit: number) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return Math.floor((state / 2147483648) * limit);
  };
  return Array.from({ length: count }, (_, i) => {
    const relations = new Map<string, MapRelation>();
    for (let n = next(9); n > 0; n -= 1) {
      const relation = rel(`${i}a${next(4)}`, `${i}b${next(5)}`, ['lures_to', 'transacts_via', 'uses_tool'][next(3)]);
      relations.set(relation.id, relation);
    }
    return src(i + 1, ...relations.values());
  });
}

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
    expect(groups.flatMap((group) => group.arms.flat()).map((hop) => hop.relation.id).sort()).toEqual(chain.map((relation) => relation.id).sort());
  });

  it('draws every relation of a loop or a many-to-many knot exactly once', () => {
    const loop = [rel('a', 'b'), rel('b', 'c'), rel('c', 'a')];
    const knot = ['x', 'y', 'z'].flatMap((from) => ['p', 'q', 'r'].map((to) => rel(from, to)));
    for (const relations of [loop, knot]) {
      const ids = buildGroups(relations, 7).flatMap((group) => group.arms.flat()).map((hop) => hop.relation.id);
      expect(ids.sort()).toEqual(relations.map((relation) => relation.id).sort());
    }
  });

  it('accepts a relation from an entity to itself', () => {
    expect(buildGroups([rel('a', 'a')], 7).flatMap((group) => group.arms.flat())).toHaveLength(1);
  });
});

describe('layoutMap', () => {
  it('draws nothing for no messages', () => {
    expect(layoutMap([], 940)).toMatchObject({ height: 0, messages: [], stations: [], lines: [], trunk: [] });
  });

  it('puts six messages on one evenly spaced trunk with their entities above and below in turn', () => {
    const map = expectReadable(SAMPLE, 940);
    expect(map.trunk).toHaveLength(1);
    const xs = map.messages.map((message) => message.from[0]);
    expect(xs.slice(1).map((x, i) => x - xs[i])).toEqual(Array.from({ length: 5 }, () => expect.closeTo(xs[1] - xs[0])));
    const trunkY = map.trunk[0][0][1];
    const sideOf = (number: number) => Math.sign(map.stations.find((station) => station.number === number)!.y - trunkY);
    expect([1, 2, 3, 5, 6].map(sideOf)).toEqual([-1, 1, -1, 1, -1]);
  });

  it('fits the six messages in one row in a 1280 px window, and says how low each row reaches', () => {
    const map = expectReadable(SAMPLE, 852);
    expect(map.trunk).toHaveLength(1);
    expect(map.rows).toEqual([map.height]);
    const long = layoutMap([...SAMPLE, ...SAMPLE.map((source) => ({ ...source, number: source.number + 6 }))], 852);
    expect(long.rows).toEqual([...long.rows].sort((a, b) => a - b));
    expect(long.rows[long.rows.length - 1]).toBe(long.height);
  });

  it('puts names on the outer side and relation text on the inner side of the line', () => {
    const map = layoutMap(SAMPLE, 940);
    const trunkY = map.trunk[0][0][1];
    for (const station of map.stations) expect(Math.abs(station.nameY - trunkY)).toBeGreaterThan(Math.abs(station.y - trunkY));
    for (const line of map.lines) expect(Math.abs(line.at.textY - trunkY)).toBeLessThan(Math.abs(line.at.y - trunkY));
  });

  it('points the arrow from source to target on either side of the centre', () => {
    const map = layoutMap([src(1, rel('hub', 'left'), rel('hub', 'right'))], 940);
    const x = (id: string) => map.stations.find((station) => station.entityId === id)!.x;
    expect(x('left')).toBeLessThan(x('hub'));
    expect(map.lines.map((line) => line.at.direction)).toEqual([-1, 1]);
  });

  it('keeps a message without relations as a stop with a note', () => {
    const map = layoutMap([{ ...src(1), note: '没有连出关系' }], 940);
    expect(map.messages[0].note?.text).toBe('没有连出关系');
    expect(map.stations).toEqual([]);
  });

  it('continues the trunk on further rows when messages do not fit', () => {
    const map = expectReadable(Array.from({ length: 20 }, (_, i) => src(i + 1, rel(`a${i}`, `b${i}`))), 940);
    expect(map.trunk.length).toBeGreaterThan(1);
    // 换行处画到右边，下一行从左边接进来
    expect(map.trunk[0][1][0]).toBeCloseTo(map.width);
    expect(map.trunk[1][0][0]).toBe(0);
    expect(map.messages.map((message) => message.number)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it('stretches one message over all the groups that belong to it', () => {
    const map = expectReadable([src(1, rel('a', 'b'), rel('c', 'd'), rel('e', 'f'))], 940);
    expect(map.messages).toHaveLength(1);
    expect(map.branches).toHaveLength(3);
    expect(map.messages[0].to[0]).toBeGreaterThan(map.messages[0].from[0]);
  });

  it('spreads a hub over several tiers instead of one long row', () => {
    const map = expectReadable([src(1, ...Array.from({ length: 9 }, (_, i) => rel(`a${i}`, 'hub')))], 940);
    expect(map.stations.filter((station) => station.entityId === 'hub')).toHaveLength(1);
    expect(new Set(map.stations.map((station) => station.y)).size).toBeGreaterThan(2);
  });

  it('leaves relations without a source off the trunk', () => {
    const map = expectReadable([src(1, rel('a', 'b')), src(0, rel('x', 'y'))], 940);
    expect(map.trunk).toHaveLength(1);
    expect(map.messages.find((message) => message.number === 0)!.from[1]).not.toBe(map.trunk[0][0][1]);
  });

  it('draws loose entities as single stations', () => {
    const map = layoutMap([{ number: 1, relations: [], loose: ['a', 'b'] }], 940);
    expect(map.stations.map((station) => station.entityId)).toEqual(['a', 'b']);
    expect(map.lines).toEqual([]);
  });

  it('runs down the page on a phone and keeps everything within its width', () => {
    const map = expectReadable(SAMPLE, 350);
    expect(map.vertical).toBe(true);
    expect(map.width).toBe(350);
    expect(new Set(map.messages.map((message) => message.from[0]))).toEqual(new Set([20]));
    const tops = map.messages.map((message) => message.from[1]);
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
  });

  it('keeps the last name of one message clear of the first name of the next on a phone', () => {
    const map = layoutMap(SAMPLE, 350);
    const of = (number: number) => map.stations.filter((station) => station.number === number);
    const gap = Math.min(...of(6).map((station) => Math.min(station.nameY, station.y))) - Math.max(...of(5).map((station) => station.metaY));
    expect(gap).toBeGreaterThanOrEqual(30);
  });

  it.each([[1, 11], [6, 23], [60, 5], [60, 77]])('keeps %i mixed messages readable at every width', (count, seed) => {
    const sources = randomSources(count, seed);
    for (const width of [320, 390, 640, 760, 940, 1280]) expectReadable(sources, width);
  });
});
