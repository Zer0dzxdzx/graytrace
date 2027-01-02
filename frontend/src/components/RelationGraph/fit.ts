import {
  layoutMap,
  TALL_BELOW,
  type MapLayout,
  type MapSource,
  type Message,
  type Point,
  type Station,
  type WidthOf,
} from './layout';
import { NAME_SIZE, textWidth } from './text';

/** 屏幕上的字最小 13px，所以图最多缩到这么小 */
export const READABLE = 13 / NAME_SIZE;
export const MOST_ZOOM = 2.2;
export const LEAST_ZOOM = 0.3;
/** 材料少的时候也别放得太大 */
const FIRST_MOST = 1.45;
const PHONE_MOST = 1.3;
/** 看全图时最多缩到这么小，再多就要滚 */
const OVERVIEW = 0.2;
/** 看全图时图上只写编号，字在屏幕上是 13px，上下各要留这么高 */
const NUMBER_ROOM = 16;
/** 试宽度时每次宽多少 */
const WIDER = 1.05;

interface Bounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface MapPlan {
  layout: MapLayout;
  /** 看得见的线、站和字占多大 */
  bounds: Bounds;
  scale: number;
}

export interface Room {
  width: number;
  /** 手机上整页一起滚，不限高 */
  height: number;
}

interface Sight extends Room {
  left: number;
  top: number;
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/* ---------- 图上的东西各占哪一块 ---------- */

/** 材料的名字对准站的正中。站拉长时是那一长条的中间。 */
export function labelX({ from, to, label }: Message): number {
  return label.anchor === 'middle' ? (from[0] + to[0]) / 2 : label.x;
}

/** 站和外面的焦点圈 */
const ringAround = ([left, top]: Point, [right, bottom]: Point): Box => ({
  left: left - 22,
  right: right + 22,
  top: top - 22,
  bottom: bottom + 22,
});

/** 一条材料的站、名字和旁边的话 */
function messageBoxes(message: Message): Box[] {
  const { number, from, to, label, note } = message;
  const words = [{ ...label, text: `材料 ${number}` }, ...(note ? [note] : [])];
  return [
    ringAround(from, to),
    ...words.map(({ text, x, y }) => {
      const width = textWidth(text, NAME_SIZE);
      const left = label.anchor === 'middle' ? labelX(message) - width / 2 : x;
      return { left, right: left + width, top: y - NAME_SIZE, bottom: y + 5 };
    }),
  ];
}

/** 一个对象的站、名字和小字，「高危」的红底也在里面 */
const stationBoxes = ({ x, y, half, nameY, metaY }: Station): Box[] => [
  ringAround([x, y], [x, y]),
  { left: x - half, right: x + half, top: nameY - NAME_SIZE, bottom: metaY + 9 },
];

const join = (boxes: Box[]): Box => ({
  left: Math.min(...boxes.map(({ left }) => left)),
  right: Math.max(...boxes.map(({ right }) => right)),
  top: Math.min(...boxes.map(({ top }) => top)),
  bottom: Math.max(...boxes.map(({ bottom }) => bottom)),
});

/** 几条材料连同它们的站和字占哪一块。不给 n 就是全部。 */
function boxOf({ messages, stations }: MapLayout, n?: number): Box {
  const isMine = ({ number }: { number: number }) => n === undefined || number === n;
  return join([
    ...messages.filter(isMine).flatMap(messageBoxes),
    ...stations.filter(isMine).flatMap(stationBoxes),
  ]);
}

function boundsOf(layout: MapLayout): Bounds {
  const { left, right, top, bottom } = boxOf(layout);
  const xs = layout.trunk.flat().map(([x]) => x);
  // 字宽是估的，两边各多留一点
  const [from, to] = [Math.min(left, ...xs) - 3, Math.max(right, ...xs) + 3];
  return { left: from, top, width: to - from, height: bottom - top };
}

/* ---------- 排多宽、画多大 ---------- */

function planAt(
  sources: MapSource[],
  widthOf: WidthOf,
  width: number,
  room: Room,
  most: number,
): MapPlan {
  const layout = layoutMap(sources, width, widthOf);
  const bounds = boundsOf(layout);
  const scale = Math.min(room.width / bounds.width, room.height / bounds.height, most);
  return { layout, bounds, scale };
}

/** 横着排时试哪些宽度，从窄到宽。越宽一行排得下越多材料，整张图越矮，但要缩得越小。 */
function widthsToTry(from: number, to: number): number[] {
  const widths: number[] = [];
  for (let width = Math.max(TALL_BELOW, from); width < to; width *= WIDER) widths.push(width);
  return to < TALL_BELOW ? widths : [...widths, to];
}

/**
 * 排成多宽，图才放得下又最大。缩到 least 还放不下，就按 least 的宽度排，由画布自己滚动。
 */
export function planMap(
  sources: MapSource[],
  widthOf: WidthOf,
  room: Room,
  least = READABLE,
): MapPlan {
  if (room.height === Infinity || room.width < TALL_BELOW) {
    const plan = planAt(sources, widthOf, room.width, room, PHONE_MOST);
    // 竖着排的图很长，高度放不下就滚动，只要宽度放得下
    return {
      ...plan,
      scale: Math.max(plan.scale, Math.min(least, room.width / plan.bounds.width)),
    };
  }

  let best: MapPlan | undefined;
  for (const width of widthsToTry(room.width / FIRST_MOST, room.width / least - 6)) {
    const plan = planAt(sources, widthOf, width, room, FIRST_MOST);
    // 一样大时选宽的，把整行铺满
    if (!best || plan.scale > best.scale * 0.995) best = plan;
  }
  if (best!.scale >= least) return best!;
  const widest = planAt(sources, widthOf, room.width / least - 6, room, FIRST_MOST);
  return { ...widest, scale: Math.max(least, widest.scale) };
}

/** 报告里的图不限高：先让行数少，第一条证据才露得出来；行数一样再让字大。 */
export function planPage(sources: MapSource[], widthOf: WidthOf, width: number): MapPlan {
  const room = { width, height: Infinity };
  if (width < TALL_BELOW) return planAt(sources, widthOf, width, room, 1);
  const plans = widthsToTry(width, width / READABLE - 6).map((wide) =>
    planAt(sources, widthOf, wide, room, 1),
  );
  return plans.reduce((best, plan) =>
    plan.layout.rows.length < best.layout.rows.length ? plan : best,
  );
}

/** 整张图都看得见的排法。材料太多时字放不下，图上只写编号。 */
export function planOverview(sources: MapSource[], widthOf: WidthOf, room: Room): MapPlan {
  const spare = { ...room, height: room.height - 2 * NUMBER_ROOM };
  const plan = planMap(sources, widthOf, spare, OVERVIEW);
  const more = NUMBER_ROOM / plan.scale;
  const { top, height } = plan.bounds;
  return { ...plan, bounds: { ...plan.bounds, top: top - more, height: height + 2 * more } };
}

/* ---------- 画布滚到哪里 ---------- */

/** 第 n 条那一行从多高开始。第一行就是最顶上；竖着排时没有行，从这一条开头 */
function rowTopOf({ rows, messages, vertical }: MapLayout, n: number, group: Box): number {
  if (vertical) return group.top;
  const y = messages.find(({ number }) => number === n)!.from[1];
  const above = rows.filter((bottom) => bottom < y).at(-1);
  return above === undefined ? 0 : above + 6;
}

/**
 * 离 y 最近、又不会切到站和字的地方：'up' 往上找，'down' 往下找。
 * 长度是屏幕上的像素，从图的顶上算起。
 */
function clearOf({ layout, bounds }: MapPlan, scale: number, y: number, way: 'up' | 'down') {
  const solid = [
    ...layout.messages.map((message) => join(messageBoxes(message))),
    ...layout.stations.map((station) => join(stationBoxes(station))),
    ...layout.lines.map(({ at }) => ({ top: at.textY - NAME_SIZE, bottom: at.textY + 5 })),
  ].map(({ top, bottom }) => [(top - bounds.top) * scale, (bottom - bounds.top) * scale]);
  const inOrder = solid.sort((a, b) => (way === 'up' ? b[1] - a[1] : a[0] - b[0]));
  return inOrder.reduce(
    (at, [top, bottom]) => (at > top && at < bottom ? (way === 'up' ? top : bottom) : at),
    y,
  );
}

/** 站下面要露出「材料 3」这几个字，至少留这么高 */
const STOP_ROOM = 50;

/** 挪到看得见 from 到 to 为止，能少挪就少挪；放不下就从 from 开始。 */
function reveal(start: number, size: number, from: number, to: number): number {
  if (to - from > size || from < start) return from;
  return Math.max(start, to - size);
}

/** 这一行比画布还高时从哪里露起：站差不多在中间，上面不切到名字。 */
function aroundStop(plan: MapPlan, scale: number, height: number, stop: number): number {
  const middle = stop - height / 2;
  const above = clearOf(plan, scale, middle, 'up');
  return stop - above < height - STOP_ROOM ? above : clearOf(plan, scale, middle, 'down');
}

/**
 * 第 n 条不在眼前时，画布该滚到哪里。看得全就不动。长度都是屏幕上的像素。
 * 从这一行的开头露起；这一行太高，连材料的站都露不出来时，就把站摆在中间。
 */
export function scrollFor(
  plan: MapPlan,
  scale: number,
  sight: Sight,
  n: number,
): Pick<Sight, 'left' | 'top'> {
  const { layout, bounds } = plan;
  const group = boxOf(layout, n);
  const across = (x: number) => (x - bounds.left) * scale;
  const down = (y: number) => (y - bounds.top) * scale;
  const left = reveal(sight.left, sight.width, across(group.left), across(group.right));
  const isSeen =
    down(group.top) > sight.top - 1 && down(group.bottom) < sight.top + sight.height + 1;
  if (isSeen) return { left, top: sight.top };

  const rowTop = down(rowTopOf(layout, n, group));
  const stop = down(layout.messages.find(({ number }) => number === n)!.from[1]);
  const top =
    stop - rowTop < sight.height - STOP_ROOM ? rowTop : aroundStop(plan, scale, sight.height, stop);
  // 后面不够一屏就多露一点上面的，别空着一大块
  const last = Math.max(0, bounds.height * scale - sight.height);
  return {
    left,
    top: top > last ? Math.min(top, clearOf(plan, scale, last, 'down')) : Math.max(0, top),
  };
}

/** 放大或缩小以后滚到哪里：正中间不动，再挪到第 n 条连名字都看得全；放不下就从它的开头露起。 */
export function zoomAround(
  { layout, bounds }: MapPlan,
  from: number,
  to: number,
  sight: Sight,
  n: number,
): Pick<Sight, 'left' | 'top'> {
  const group = boxOf(layout, n);
  const [middleX, middleY] = [sight.left + sight.width / 2, sight.top + sight.height / 2];
  const [left, top] = [
    (middleX * to) / from - sight.width / 2,
    (middleY * to) / from - sight.height / 2,
  ];
  const across = (x: number) => (x - bounds.left) * to;
  const down = (y: number) => (y - bounds.top) * to;
  const rowTop = down(rowTopOf(layout, n, group));
  const isRowShort = down(group.bottom) - rowTop <= sight.height;
  return {
    left: reveal(left, sight.width, across(group.left), across(group.right)),
    top: reveal(top, sight.height, isRowShort ? rowTop : down(group.top), down(group.bottom)),
  };
}

/** 画布放不下整张图时露多高：从 top 起能露多少露多少，不从站和字的中间切断。放得下就不用管。 */
export function cutAt(plan: MapPlan, scale: number, room: Room, top: number): number | undefined {
  const height = plan.bounds.height * scale;
  if (height <= room.height + 1) return undefined;
  const bottom = top + room.height;
  return Math.floor((bottom < height ? clearOf(plan, scale, bottom, 'up') : height) - top);
}
