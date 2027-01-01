/**
 * 把「材料 → 实体 → 关系」排成一张线路图，只算坐标，不管颜色和文字。
 *
 * 宽屏：材料依次排在一条横的主线上，每条材料的实体排在主线的上方或下方，放不下就另起一行。
 * 手机：主线竖着走，实体都在右边。
 *
 * 任何数据都能画，因为先把关系拆成一个个「中心 + 几支」（见 buildGroups）：
 * 中心旁边每一支是一串实体，支和支不相交，所以线不会交叉。
 * 代价是有些实体会在图上出现两次，但每条关系只画一次。
 */

export interface MapRelation {
  id: string;
  source: string;
  target: string;
  type: string;
}

export interface MapSource {
  /** 材料编号。0 = 找不到出处的关系，单独放在主线之外 */
  number: number;
  relations: MapRelation[];
  /** 没有关系、但也要画出来的实体 */
  loose?: string[];
  /** 没有东西可画时，写在材料名旁边的话 */
  note?: string;
}

export type Point = [x: number, y: number];

interface TextAt {
  x: number;
  y: number;
  anchor: 'start' | 'middle';
}

export interface Station {
  key: string;
  entityId: string;
  number: number;
  x: number;
  y: number;
  /** 名称和它下面那行小字的基线 */
  nameY: number;
  metaY: number;
}

export interface RelationLine {
  key: string;
  relationId: string;
  type: string;
  number: number;
  points: Point[];
  /** 箭头和文字在线上的位置；direction 是关系的方向，1 = 向右 */
  at: { x: number; y: number; direction: 1 | -1; textY: number; room: number };
}

export interface Message {
  key: string;
  number: number;
  /** 材料连着好几组实体时，站会拉长成一条，从 from 到 to */
  from: Point;
  to: Point;
  label: TextAt;
  note?: TextAt & { text: string };
}

export interface MapLayout {
  width: number;
  height: number;
  vertical: boolean;
  /** 一个名称最多能写多宽，超出的由画图的人截断 */
  labelWidth: number;
  /** 宽屏时每一行画到多低。画布只露出整行，不从名称中间切断 */
  rows: number[];
  /** 主线，每行一段 */
  trunk: Point[][];
  /** 从材料连到实体的线 */
  branches: Array<{ key: string; number: number; points: Point[] }>;
  messages: Message[];
  stations: Station[];
  lines: RelationLine[];
}

/* ---------- 第一步：把关系拆成「中心 + 几支」 ---------- */

interface Hop {
  relation: MapRelation;
  entityId: string;
}

export interface Group {
  center: string;
  arms: Hop[][];
}

const otherEnd = (relation: MapRelation, id: string) => (relation.source === id ? relation.target : relation.source);

/** 一支最长能有几个实体，由每行放得下几列决定。columns = 2 是手机：中心旁边只放一层。 */
function armLimit(columns: number, degree: number, used: number): number {
  if (columns <= 2) return 1;
  if (degree <= 2) return Math.max(1, columns - 1 - (used || degree - 1));
  return columns >= 5 ? Math.floor((columns - 5) / 2) + 1 : columns - 2;
}

/**
 * 每次取剩下的关系里连得最多的实体当中心，从它往外走。
 * 只有「一进一出」的实体才继续往下走；遇到另一个中心就停，留给它自己那一组。
 */
export function buildGroups(relations: MapRelation[], columns: number): Group[] {
  const links = new Map<string, MapRelation[]>();
  for (const relation of relations) {
    for (const id of new Set([relation.source, relation.target])) links.set(id, [...(links.get(id) ?? []), relation]);
  }

  const left = new Set(relations);
  const remaining = (id: string) => links.get(id)!.filter((relation) => left.has(relation));
  const groups: Group[] = [];

  while (left.size > 0) {
    let center = '';
    let degree = 0;
    for (const id of links.keys()) {
      const count = remaining(id).length;
      if (count > degree) [center, degree] = [id, count];
    }

    const seen = new Set([center]);
    const arms: Hop[][] = [];
    for (const first of remaining(center)) {
      if (!left.has(first)) continue;
      const limit = armLimit(columns, degree, arms[0]?.length ?? 0);
      const arm: Hop[] = [];
      let at = center;
      let next: MapRelation | undefined = first;
      while (next) {
        left.delete(next);
        at = otherEnd(next, at);
        arm.push({ relation: next, entityId: at });
        if (seen.has(at) || arm.length >= limit || links.get(at)!.length > 2) break;
        seen.add(at);
        next = remaining(at).find((relation) => links.get(otherEnd(relation, at))!.length <= 2);
      }
      seen.add(at);
      arms.push(arm);
    }
    groups.push({ center, arms });
  }
  return groups;
}

/* ---------- 宽屏 ---------- */

/** 左右留白，正好放下半个名称 */
const EDGE = 60;
/** 相邻两站至少隔这么远，名称才不会挤在一起。1280 宽的窗口也要放得下七列 */
const MIN_STEP = 120;
/** 材料站在自己那一列的左边一点，线先斜着走再转直 */
const SHIFT = 40;
/** 主线到第一排实体、一排实体到更外面一排的距离 */
const RISE = 106;
const TIER = 100;
/** 最外一排实体的名称要占的高度：在上方、在下方 */
const LABEL_ABOVE = 68;
const LABEL_BELOW = 62;
export const ROW_GAP = 34;
/** 岔线：先直走，再斜着并到竖线上，再斜着拐出去 */
const FORK_START = 50;
const FORK_BEND = 28;

type Side = 'up' | 'down';

interface Cell {
  column: number;
  tier: number;
}

interface Shape {
  /** 中心左边、右边各占几列 */
  left: number;
  right: number;
  tiers: number;
  stations: Array<Cell & { entityId: string }>;
  lines: Array<{ relation: MapRelation; inner: string; from: Cell; to: Cell; forked: boolean }>;
}

/** 一组实体各在第几列、第几排，中心是第 0 列第 0 排。 */
function shapeOf({ center, arms }: Group, columns: number): Shape {
  const shape: Shape = { left: 0, right: 0, tiers: 0, stations: [{ entityId: center, column: 0, tier: 0 }], lines: [] };
  // 同一种关系的几支排在一起，共用的那一小段线才不会一会儿一个颜色
  const sorted = arms.length > 2 ? [...arms].sort((a, b) => a[0].relation.type.localeCompare(b[0].relation.type)) : arms;
  const leftCount = arms.length === 2 || (arms.length > 2 && columns >= 5) ? Math.floor(arms.length / 2) : 0;

  sorted.forEach((arm, i) => {
    const isLeft = i < leftCount;
    const forked = (isLeft ? leftCount : arms.length - leftCount) > 1;
    const tier = isLeft ? i : i - leftCount;
    const direction = isLeft ? -1 : 1;
    let from: Cell = { column: 0, tier: 0 };
    let inner = center;
    arm.forEach((hop, depth) => {
      const to: Cell = { column: from.column + direction * (forked && depth === 0 ? 2 : 1), tier };
      shape.stations.push({ entityId: hop.entityId, ...to });
      shape.lines.push({ relation: hop.relation, inner, from, to, forked: forked && depth === 0 });
      from = to;
      inner = hop.entityId;
    });
    shape.left = Math.max(shape.left, -from.column);
    shape.right = Math.max(shape.right, from.column);
    shape.tiers = Math.max(shape.tiers, tier);
  });
  return shape;
}

interface PlacedMessage {
  source: MapSource;
  part: number;
  columns: number[];
  groups: Array<{ shape: Shape; column: number; side: Side }>;
}

interface Row {
  /** 主线上已经用到第几列，上下两侧各从第几列开始是空的 */
  last: number;
  free: Record<Side, number>;
  messages: PlacedMessage[];
}

const newRow = (): Row => ({ last: 0, free: { up: 1, down: 1 }, messages: [] });

/** 依次给每条材料找位置：上下两侧哪边能更靠左就放哪边，一样靠左就和上一组错开。 */
function placeRows(sources: MapSource[], columns: number): Row[] {
  const rows = [newRow()];
  let row = rows[0];
  let lastSide: Side = 'down';

  for (const source of sources) {
    const shapes = [
      ...buildGroups(source.relations, columns),
      ...(source.loose ?? []).map((center) => ({ center, arms: [] })),
    ].map((group) => shapeOf(group, columns));

    // 找不到出处的关系不接在主线上，所以另起一行
    if ((shapes.length === 0 && row.last >= columns) || (source.number === 0 && row.last > 0)) rows.push(row = newRow());
    let message: PlacedMessage = { source, part: 0, columns: [], groups: [] };
    row.messages.push(message);

    if (shapes.length === 0) {
      row.last += 1;
      message.columns.push(row.last);
      continue;
    }

    for (const shape of shapes) {
      const startOn = (side: Side) => Math.max(row.last + 1, row.free[side] + shape.left);
      const opposite: Side = lastSide === 'up' ? 'down' : 'up';
      let side: Side = startOn(lastSide) < startOn(opposite) ? lastSide : opposite;
      if (startOn(side) + shape.right > columns) {
        rows.push(row = newRow());
        // 这条材料的前半截已经画在上一行了，下一行接着画
        const next: PlacedMessage = { source, part: message.columns.length > 0 ? message.part + 1 : message.part, columns: [], groups: [] };
        if (message.columns.length === 0) rows[rows.length - 2].messages.pop();
        message = next;
        row.messages.push(message);
        side = 'up';
      }
      const column = startOn(side);
      row.last = column;
      row.free[side] = column + shape.right + 1;
      lastSide = side;
      message.columns.push(column);
      message.groups.push({ shape, column, side });
    }
  }
  return rows.filter((item) => item.messages.length > 0);
}

function wideLayout(sources: MapSource[], width: number): MapLayout {
  const columns = Math.max(3, Math.floor((width - 2 * EDGE) / MIN_STEP) + 1);
  const step = Math.max(MIN_STEP, (width - 2 * EDGE) / (columns - 1));
  const fullWidth = 2 * EDGE + step * (columns - 1);
  const xOf = (column: number) => EDGE + step * (column - 1);

  const layout: MapLayout = {
    width: fullWidth, height: 0, vertical: false, labelWidth: Math.min(step - 4, 2 * EDGE), rows: [], trunk: [], branches: [], messages: [], stations: [], lines: [],
  };
  const rows = placeRows(sources, columns);
  let top = 0;

  rows.forEach((row, rowIndex) => {
    const groups = row.messages.flatMap((message) => message.groups);
    const reach = (side: Side) => {
      const tiers = groups.filter((group) => group.side === side).map((group) => group.shape.tiers);
      return tiers.length > 0 ? RISE + TIER * Math.max(...tiers) : 0;
    };
    const [up, down] = [reach('up'), reach('down')];
    const trunkY = top + (up ? up + LABEL_ABOVE : LABEL_ABOVE - 26);

    const firstX = xOf(row.messages[0].columns[0]) - SHIFT;
    const lastX = xOf(row.last) - SHIFT;
    if (row.messages[0].source.number > 0) {
      const hasNext = rows[rowIndex + 1]?.messages[0].source.number;
      // 换行的地方主线一直画到边上，下一行再从边上接进来
      layout.trunk.push([[rowIndex > 0 ? 0 : firstX, trunkY], [hasNext ? fullWidth : lastX, trunkY]]);
    }

    for (const message of row.messages) {
      const { number, note } = message.source;
      const key = `m${number}-${message.part}`;
      const from: Point = [xOf(message.columns[0]) - SHIFT, trunkY];
      const above = message.groups[0]?.side === 'down';
      layout.messages.push({
        key,
        number,
        from,
        to: [xOf(message.columns[message.columns.length - 1]) - SHIFT, trunkY],
        label: { x: from[0], y: trunkY + (above ? -23 : 35), anchor: 'middle' },
        note: note && message.groups.length === 0 ? { x: from[0], y: trunkY + 55, anchor: 'middle', text: note } : undefined,
      });

      message.groups.forEach(({ shape, column, side }, groupIndex) => {
        const out = side === 'up' ? -1 : 1;
        const pointOf = (cell: Cell): Point => [xOf(column + cell.column), trunkY + out * (RISE + TIER * cell.tier)];
        const [centerX, centerY] = pointOf({ column: 0, tier: 0 });
        const groupKey = `${key}-${groupIndex}`;
        layout.branches.push({
          key: groupKey,
          number,
          points: [[centerX - SHIFT, trunkY], [centerX, trunkY + out * SHIFT], [centerX, centerY]],
        });

        shape.stations.forEach((station, i) => {
          const [x, y] = pointOf(station);
          layout.stations.push({
            key: `${groupKey}-s${i}`, entityId: station.entityId, number, x, y,
            nameY: y + (out < 0 ? -51 : 37),
            metaY: y + (out < 0 ? -30 : 58),
          });
        });

        for (const line of shape.lines) {
          const [start, end] = [pointOf(line.from), pointOf(line.to)];
          const direction = end[0] > start[0] ? 1 : -1;
          const points: Point[] = [start];
          if (line.to.tier !== line.from.tier) {
            const riser = start[0] + direction * (FORK_START + FORK_BEND);
            points.push(
              [start[0] + direction * FORK_START, start[1]],
              [riser, start[1] + out * FORK_BEND],
              [riser, end[1] - out * FORK_BEND],
              [riser + direction * FORK_BEND, end[1]],
            );
          }
          points.push(end);
          // 岔线的文字都对齐在拐弯以后的那一段
          const clear = line.forked ? start[0] + direction * (FORK_START + 2 * FORK_BEND) : start[0];
          layout.lines.push({
            key: `${groupKey}-r${line.relation.id}`,
            relationId: line.relation.id,
            type: line.relation.type,
            number,
            points,
            at: {
              x: (clear + end[0]) / 2,
              y: end[1],
              direction: line.relation.source === line.inner ? direction : (-direction as 1 | -1),
              textY: end[1] + (out < 0 ? 27 : -15),
              room: Math.abs(end[0] - clear) - 28,
            },
          });
        }
      });
    }

    const hasNote = row.messages.some((message) => message.groups.length === 0 && message.source.note);
    const bottom = trunkY + (down ? down + LABEL_BELOW : hasNote ? 60 : 42);
    layout.rows.push(bottom);
    top = bottom + ROW_GAP;
  });

  layout.height = Math.max(0, top - ROW_GAP);
  return layout;
}

/* ---------- 手机 ---------- */

const TRUNK_X = 20;
const CENTER_X = 96;
/** 相邻两支的距离。上一支的名称写在线的上方，最后一支写在下方，所以最后一格可以窄些 */
const ARM_GAP = 83;
const LAST_ARM_GAP = 56;
/** 上一组的名称写在线下、这一组的写在线上时，中间多留一点 */
const FACING_GAP = 20;

function tallLayout(sources: MapSource[], width: number): MapLayout {
  const endX = width - 60;
  const layout: MapLayout = {
    width, height: 0, vertical: true, labelWidth: 120, rows: [], trunk: [], branches: [], messages: [], stations: [], lines: [],
  };
  const trunkYs: number[] = [];
  let y = 24;
  let endsBelow = false;

  for (const source of sources) {
    const { number, note } = source;
    const key = `m${number}-0`;
    const groups = [...buildGroups(source.relations, 2), ...(source.loose ?? []).map((center): Group => ({ center, arms: [] }))];
    const facing = (group?: Group) => (endsBelow && group && group.arms.length > 1 ? FACING_GAP : 0);
    y += facing(groups[0]);
    const from: Point = [TRUNK_X, y];
    let to = from;
    if (number > 0) trunkYs.push(y);

    groups.forEach((group, groupIndex) => {
      if (groupIndex > 0) y += facing(group);
      const groupKey = `${key}-${groupIndex}`;
      const centerY = y + 40;
      to = [TRUNK_X, y];
      layout.branches.push({ key: groupKey, number, points: [to, [TRUNK_X + 40, centerY], [CENTER_X, centerY]] });
      layout.stations.push({
        key: `${groupKey}-s0`, entityId: group.center, number, x: CENTER_X, y: centerY, nameY: centerY + 32, metaY: centerY + 50,
      });

      let armY = centerY;
      group.arms.forEach(([hop], i) => {
        const isLast = i === group.arms.length - 1;
        if (i > 0) armY += isLast ? LAST_ARM_GAP : ARM_GAP;
        const forked = group.arms.length > 1;
        const riser = CENTER_X + 72;
        const points: Point[] = i === 0
          ? [[CENTER_X, armY], [endX, armY]]
          : [[CENTER_X, centerY], [riser - 20, centerY], [riser, centerY + 20], [riser, armY - 20], [riser + 20, armY], [endX, armY]];
        const clear = forked ? riser + 20 : CENTER_X;
        layout.lines.push({
          key: `${groupKey}-r${hop.relation.id}`,
          relationId: hop.relation.id,
          type: hop.relation.type,
          number,
          points,
          at: {
            x: (clear + endX) / 2,
            y: armY,
            direction: hop.relation.source === group.center ? 1 : -1,
            textY: armY - 13,
            room: endX - clear - 16,
          },
        });
        layout.stations.push({
          key: `${groupKey}-s${i + 1}`, entityId: hop.entityId, number, x: endX, y: armY,
          nameY: armY + (isLast ? 32 : -50),
          metaY: armY + (isLast ? 50 : -32),
        });
      });
      y = Math.max(centerY, armY) + 52 + 30;
      endsBelow = group.arms.length > 0;
    });

    layout.messages.push({
      key,
      number,
      from,
      to,
      label: { x: TRUNK_X + 22, y: from[1] + 6, anchor: 'start' },
      note: note && groups.length === 0 ? { x: TRUNK_X + 88, y: from[1] + 6, anchor: 'start', text: note } : undefined,
    });
    if (groups.length === 0) {
      y += 50;
      endsBelow = false;
    }
  }

  if (trunkYs.length > 0) layout.trunk.push([[TRUNK_X, trunkYs[0]], [TRUNK_X, trunkYs[trunkYs.length - 1]]]);
  layout.height = Math.max(0, y - 26);
  return layout;
}

/** 窄于这个宽度就竖着排 */
export const TALL_BELOW = 620;
const TALL_MAX = 440;

export function layoutMap(sources: MapSource[], width: number): MapLayout {
  return width < TALL_BELOW ? tallLayout(sources, Math.min(TALL_MAX, Math.max(260, width))) : wideLayout(sources, width);
}

/** 方向键的顺序：每条材料先是材料自己，再是它的实体，再是关系。 */
export function focusOrder({ messages, stations, lines }: MapLayout): string[] {
  return messages.flatMap(({ key, number }) => {
    const mine = (item: { key: string; number: number }) => item.number === number && item.key.startsWith(`${key}-`);
    return [key, ...stations.filter(mine).map((item) => item.key), ...lines.filter(mine).map((item) => item.key)];
  });
}
