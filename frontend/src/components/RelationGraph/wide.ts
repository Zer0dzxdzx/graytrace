import { buildGroups, type Group } from './groups';
import type { MapLayout, MapRelation, MapSource, Point, WidthOf } from './layout';
import { NAME_SIZE, textWidth } from './text';

/** 左右至少留这么宽 */
const EDGE = 54;
/** 相邻两站至少隔这么远。1024 宽的窗口也要放得下七列 */
const MIN_STEP = 112;
/** 同一排两个名字之间至少空这么多 */
const WORD_GAP = 12;
/** 材料站在自己那一列的左边一点，线先斜着走再转直 */
const SHIFT = 40;
/** 主线到第一排实体、一排实体到更外面一排的距离 */
const RISE = 98;
const TIER = 100;
/** 最外一排实体的名称要占的高度：在上方、在下方 */
const LABEL_ABOVE = 68;
const LABEL_BELOW = 66;
const ROW_GAP = 30;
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
  const shape: Shape = {
    left: 0,
    right: 0,
    tiers: 0,
    stations: [{ entityId: center, column: 0, tier: 0 }],
    lines: [],
  };
  // 同一种关系的几支排在一起，共用的那一小段线才不会一会儿一个颜色
  const sorted =
    arms.length > 2
      ? [...arms].sort((a, b) => a[0].relation.type.localeCompare(b[0].relation.type))
      : arms;
  const leftCount =
    arms.length === 2 || (arms.length > 2 && columns >= 5) ? Math.floor(arms.length / 2) : 0;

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

/* ---------- 每条材料排在第几行、第几列 ---------- */

interface PlacedGroup {
  shape: Shape;
  column: number;
  side: Side;
}

interface PlacedMessage {
  source: MapSource;
  part: number;
  columns: number[];
  groups: PlacedGroup[];
}

interface Row {
  /** 主线上已经用到第几列，上下两侧各从第几列开始是空的 */
  last: number;
  free: Record<Side, number>;
  messages: PlacedMessage[];
}

const newRow = (): Row => ({ last: 0, free: { up: 1, down: 1 }, messages: [] });

/** 一行里的字：在哪一排、第几列、半边多宽 */
interface Word {
  lane: string;
  column: number;
  half: number;
}

function wordsOf(messages: PlacedMessage[], widthOf: WidthOf): Word[] {
  return messages.flatMap(({ source: { number, note }, columns: [column], groups }) => [
    { lane: 'name', column, half: textWidth(`材料 ${number}`, NAME_SIZE) / 2 },
    ...(note && groups.length === 0
      ? [{ lane: 'note', column, half: textWidth(note, NAME_SIZE) / 2 }]
      : []),
    ...groups.flatMap(({ shape, column: center, side }) =>
      shape.stations.map(({ entityId, column: at, tier }) => ({
        lane: `${side}${tier}`,
        column: center + at,
        half: widthOf(entityId) / 2,
      })),
    ),
  ]);
}

/** 材料的字对着材料站，站比这一列靠左 */
const startOf = ({ lane, half }: Word) => half + (lane === 'name' || lane === 'note' ? SHIFT : 0);

/** 每一列摆在哪里：至少隔 step，名字长的多隔一点，谁也不压着谁。第 n 列是 xs[n]。 */
function columnXs(words: Word[], columns: number, left: number, step: number): number[] {
  const xs = [0, left];
  for (let column = 2; column <= columns; column += 1) {
    const clear = words
      .filter((word) => word.column === column)
      .flatMap((word) => [
        // 旁边一列可能有竖着下来的线
        ...(word.lane === 'note' ? [xs[column - 1] + startOf(word) + WORD_GAP] : []),
        ...words
          .filter((other) => other.lane === word.lane && other.column < column)
          .map((other) => xs[other.column] + other.half + WORD_GAP + word.half),
      ]);
    xs.push(Math.max(xs[column - 1] + step, ...clear));
  }
  return xs;
}

const usedColumns = ({ last, free }: Row) => Math.max(last, free.up - 1, free.down - 1);

interface Page {
  width: number;
  /** 第一列在哪里 */
  left: number;
  widthOf: WidthOf;
}

/** 每列都隔 step 时放得下几列 */
const columnsIn = ({ width, left }: Page, step = MIN_STEP) =>
  Math.max(3, Math.floor((width - left - EDGE) / step) + 1);

/** 每列至少隔 step 时各列摆在哪里；超出右边就是 null */
function rowAt(row: Row, { width, left, widthOf }: Page, step: number): number[] | null {
  const words = wordsOf(row.messages, widthOf);
  const columns = usedColumns(row);
  const xs = columnXs(words, columns, left, step);
  const end = Math.max(EDGE, ...words.filter((w) => w.column === columns).map(({ half }) => half));
  return xs[columns] + end <= width + 0.01 ? xs : null;
}

/** 排得松一点，把这一行铺开；放不下再挤近一点。 */
function spread(row: Row, page: Page): number[] {
  const loose = (page.width - page.left - EDGE) / (columnsIn(page) - 1);
  for (let step = loose; step > MIN_STEP; step -= 4) {
    const xs = rowAt(row, page, step);
    if (xs) return xs;
  }
  return columnXs(wordsOf(row.messages, page.widthOf), usedColumns(row), page.left, MIN_STEP);
}

/** 一组放在主线哪一侧：哪边能更靠左就放哪边，一样靠左就和上一组错开。 */
function sideFor({ last, free }: Row, { left }: Shape, lastSide: Side): [Side, number] {
  const startOn = (side: Side) => Math.max(last + 1, free[side] + left);
  const opposite: Side = lastSide === 'up' ? 'down' : 'up';
  const side = startOn(lastSide) < startOn(opposite) ? lastSide : opposite;
  return [side, startOn(side)];
}

/** 把一组接在一行的最后一条材料上。side 是放在了哪一侧。 */
function withGroup(row: Row, shape: Shape, lastSide: Side): Row & { side: Side } {
  const [side, column] = sideFor(row, shape, lastSide);
  const message = row.messages.at(-1)!;
  return {
    side,
    last: column,
    free: { ...row.free, [side]: column + shape.right + 1 },
    messages: [
      ...row.messages.slice(0, -1),
      {
        ...message,
        columns: [...message.columns, column],
        groups: [...message.groups, { shape, column, side }],
      },
    ],
  };
}

const blank = (source: MapSource, part = 0): PlacedMessage => ({
  source,
  part,
  columns: [],
  groups: [],
});

/** 一条材料拆成几组。名字都很长时一行放得下的列少，拆得短一点。 */
function shapesOf({ relations, loose = [] }: MapSource, page: Page): Shape[] {
  const ids = relations.flatMap(({ source, target }) => [source, target]);
  const widest = Math.max(0, ...ids.map(page.widthOf)) + WORD_GAP;
  const columns = columnsIn(page, Math.max(MIN_STEP, widest));
  const groups = [
    ...buildGroups(relations, columns),
    ...loose.map((center) => ({ center, arms: [] })),
  ];
  return groups.map((group) => shapeOf(group, columns));
}

/** 没有东西可画的材料，只占主线上的一列 */
function withBare(row: Row, source: MapSource): Row {
  const last = row.last + 1;
  return { ...row, last, messages: [...row.messages, { ...blank(source), columns: [last] }] };
}

/** 依次给每条材料找位置，一行放不下就另起一行。breakAt 是一定要另起一行的那条。 */
function placeRows(sources: MapSource[], page: Page, breakAt?: number): Row[] {
  const rows = [newRow()];
  let row = rows[0];
  let lastSide: Side = 'down';
  const put = (next: Row) => rows.splice(-1, 1, (row = next));
  const fits = (next: Row) => rowAt(next, page, MIN_STEP) !== null;

  for (const source of sources) {
    const shapes = shapesOf(source, page);
    // 找不到出处的关系不接在主线上，所以另起一行
    const mustBreak = source.number === 0 || source.number === breakAt;
    const isFull = shapes.length === 0 && !fits(withBare(row, source));
    if (row.last > 0 && (mustBreak || isFull)) rows.push((row = newRow()));
    put(
      shapes.length === 0
        ? withBare(row, source)
        : { ...row, messages: [...row.messages, blank(source)] },
    );

    for (const shape of shapes) {
      let next = withGroup(row, shape, lastSide);
      if (!fits(next) && row.last > 0) {
        const { columns, part } = row.messages.at(-1)!;
        const hasStarted = columns.length > 0;
        if (!hasStarted) put({ ...row, messages: row.messages.slice(0, -1) });
        // 前半截已经画在上一行了，下一行接着画
        rows.push((row = { ...newRow(), messages: [blank(source, part + Number(hasStarted))] }));
        next = withGroup(row, shape, 'down');
      }
      lastSide = next.side;
      put(next);
    }
  }
  return rows.filter((item) => item.messages.length > 0);
}

/** 最后一行只剩一条材料时，从上一行匀一条下来，不让它孤零零的。 */
function balancedRows(sources: MapSource[], page: Page): Row[] {
  const rows = placeRows(sources, page);
  const [before, last] = [rows.at(-2), rows.at(-1)];
  if (!before || last!.messages.length > 1 || before.messages.length < 3) return rows;
  const moved = placeRows(sources, page, before.messages.at(-1)!.source.number);
  return moved.length === rows.length ? moved : rows;
}

/* ---------- 算坐标 ---------- */

interface Frame {
  xs: number[];
  trunkY: number;
}

/** 一组实体的站、线和连到主线的那一段 */
function drawGroup(
  layout: MapLayout,
  { shape, column, side }: PlacedGroup,
  { key, number }: { key: string; number: number },
  { xs, trunkY }: Frame,
  widthOf: WidthOf,
) {
  const out = side === 'up' ? -1 : 1;
  const pointOf = (cell: Cell): Point => [
    xs[column + cell.column],
    trunkY + out * (RISE + TIER * cell.tier),
  ];
  const [centerX, centerY] = pointOf({ column: 0, tier: 0 });
  layout.branches.push({
    key,
    number,
    points: [
      [centerX - SHIFT, trunkY],
      [centerX, trunkY + out * SHIFT],
      [centerX, centerY],
    ],
  });

  shape.stations.forEach((station, i) => {
    const [x, y] = pointOf(station);
    layout.stations.push({
      key: `${key}-s${i}`,
      entityId: station.entityId,
      number,
      x,
      y,
      half: widthOf(station.entityId) / 2,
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
      key: `${key}-r${line.relation.id}`,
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
}

function drawMessage(
  layout: MapLayout,
  { source: { number, note }, part, columns, groups }: PlacedMessage,
  frame: Frame,
  widthOf: WidthOf,
) {
  const { xs, trunkY } = frame;
  const key = `m${number}-${part}`;
  const from: Point = [xs[columns[0]] - SHIFT, trunkY];
  const isAbove = groups[0]?.side === 'down';
  layout.messages.push({
    key,
    number,
    from,
    to: [xs[columns.at(-1)!] - SHIFT, trunkY],
    label: { x: from[0], y: trunkY + (isAbove ? -23 : 35), anchor: 'middle' },
    note:
      note && groups.length === 0
        ? { x: from[0], y: trunkY + 55, anchor: 'middle', text: note }
        : undefined,
  });
  groups.forEach((group, i) =>
    drawGroup(layout, group, { key: `${key}-${i}`, number }, frame, widthOf),
  );
}

/** 一行往上、往下各画到多远，没有东西是 0。 */
function reachOf({ messages }: Row, side: Side): number {
  const tiers = messages
    .flatMap(({ groups }) => groups)
    .filter((group) => group.side === side)
    .map(({ shape }) => shape.tiers);
  return tiers.length > 0 ? RISE + TIER * Math.max(...tiers) : 0;
}

/** 分好行，再定第一列摆在哪里：最左边的字要露得全，每行都从同一列开始，上下才对得齐。 */
function pageOf(sources: MapSource[], page: Page): { rows: Row[]; page: Page } {
  const rows = balancedRows(sources, page);
  const first = rows
    .flatMap(({ messages }) => wordsOf(messages, page.widthOf))
    .filter(({ column }) => column === 1);
  const left = Math.max(...first.map(startOf)) + 2;
  // 往右让了以后，每行的第一条可能换了，再排一次
  return left > page.left ? pageOf(sources, { ...page, left }) : { rows, page };
}

export function wideLayout(sources: MapSource[], width: number, widthOf: WidthOf): MapLayout {
  const { rows, page } = pageOf(sources, { width, left: EDGE, widthOf });
  const layout: MapLayout = {
    width,
    height: 0,
    vertical: false,
    rows: [],
    trunk: [],
    branches: [],
    messages: [],
    stations: [],
    lines: [],
  };
  let top = 0;
  rows.forEach((row, i) => {
    const [up, down] = [reachOf(row, 'up'), reachOf(row, 'down')];
    const trunkY = top + (up ? up + LABEL_ABOVE : LABEL_ABOVE - 26);
    const xs = spread(row, page);
    if (row.messages[0].source.number > 0) {
      const hasNext = rows[i + 1]?.messages[0].source.number;
      // 换行的地方主线一直画到边上，下一行再从边上接进来
      layout.trunk.push([
        [i > 0 ? 0 : xs[row.messages[0].columns[0]] - SHIFT, trunkY],
        [hasNext ? width : xs[row.last] - SHIFT, trunkY],
      ]);
    }
    row.messages.forEach((message) => drawMessage(layout, message, { xs, trunkY }, widthOf));

    const hasNote = row.messages.some(({ groups, source }) => groups.length === 0 && source.note);
    const bottom = trunkY + (down ? down + LABEL_BELOW : hasNote ? 62 : 42);
    layout.rows.push(bottom);
    top = bottom + ROW_GAP;
  });
  layout.height = Math.max(0, top - ROW_GAP);
  return layout;
}
