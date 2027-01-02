import { routePath } from '../../components/Marks/route';

/** 并排的线，中心相距多少 */
const TRACK = 19;

export interface Line {
  key: 'others' | 'all' | 'lures' | 'transacts' | 'stop' | 'aside' | 'sign' | 'source';
  kind: 'other' | 'lures' | 'transacts' | 'stop' | 'fail' | 'source';
  d: string;
  /** 选中的结论用得上它。用不上的也留在页面里不显示，换结论时才能把它收回去。 */
  on: boolean;
}

/** 一处原文、一步，或者结论那一头：线走到这里，它的圈才着墨。 */
export interface Station {
  kind: 'ring' | 'pill' | 'end';
  x: number;
  y: number;
  width: number;
  /** 圈的笔画，分成两半，都从线进来的那一侧开始 */
  d: string;
  turn: number;
  stroke: number;
  /** 领头的那条线（蓝线，反例是浅蓝线）从第一站走到这里要走多远 */
  distance: number;
}

export interface Drawing {
  /** 三栏的图；false 是手机上从上往下读的版面 */
  wide: boolean;
  /** 选中的结论有没有依据 */
  found: boolean;
  lines: Line[];
  arrows: [x: number, y: number, angle: number][];
  stations: Station[];
  /** 并排的线从横坐标多少开始。换算成领头线走过的距离，就知道什么时候该出发。 */
  begins: { others: number; relations: number; end: number };
}

/** 圈的左边中点出发，一半走上面，一半走下面，在右边合拢。turn 把起点转到线进来的那一侧。 */
function station(
  el: HTMLElement,
  kind: Station['kind'],
  turn: number,
  { x, y }: { x: number; y: number },
  distance: number,
): Station {
  const stroke = parseFloat(getComputedStyle(el).borderTopWidth) || 0;
  const r = (el.offsetWidth - stroke) / 2;
  const straight = (el.offsetHeight - el.offsetWidth) / 2;
  const half = (up: 1 | -1) =>
    `M${x - r},${y}v${-up * straight}a${r},${r} 0 0 ${up > 0 ? 1 : 0} ${2 * r},0v${up * straight}`;
  return { kind, x, y, width: el.offsetWidth, d: half(1) + half(-1), turn, stroke, distance };
}

/**
 * 站和文字都由 CSS 排好，这里量出它们的位置，再把线接上去。
 * found = 选中的结论有没有依据：有，蓝线从原文一路接到结论；没有，结论那头只有灰色虚线，从质检开始，接不回任何一句话。
 */
export function draw(map: HTMLElement, found: boolean): Drawing {
  const base = map.getBoundingClientRect();
  const center = (el: Element) => {
    const box = el.getBoundingClientRect();
    return { x: box.left - base.left + box.width / 2, y: box.top - base.top + box.height / 2 };
  };
  const rings = Array.from(map.querySelectorAll<HTMLElement>('.gt-stops .gt-ring'));
  const [first, last] = [center(rings[0]), center(rings[rings.length - 1])];
  const terminus = map.querySelector<HTMLElement>('.gt-terminus')!;
  const end = center(terminus);
  const aside = center(map.querySelector('.gt-aside__cross')!);
  const pills = Array.from(map.querySelectorAll<HTMLElement>('.gt-pill'));
  const steps = pills.map(center);
  const [left, check] = [first.x, steps[3]];
  // 量中心再减半高：动画会缩放这一站，中心不变，上沿会变
  const top = check.y - pills[3].offsetHeight / 2;
  const edge = -base.left;

  /** 拐到横着的那一段以后，横坐标加上它就是走过的距离。圆角省下的一两个像素不计。 */
  const distances = (y: number, bend: number) => {
    const turn = y - bend - first.y + bend * Math.SQRT2 - (left + bend);
    return {
      stations: [
        ...rings.map((ring) => station(ring, 'ring', 90, center(ring), center(ring).y - first.y)),
        ...pills.map((pill, i) => station(pill, 'pill', 0, steps[i], turn + steps[i].x)),
        ...(found ? [station(terminus, 'end', end.y < y ? -90 : 90, end, Infinity)] : []),
      ],
      begins: { others: turn + edge, relations: turn + steps[2].x, end: turn + end.x },
    };
  };

  if (end.y >= top) {
    const y = check.y;
    const bend = 22;
    const down: [number, number][] = [
      [left, first.y],
      [left, y - bend],
      [left + bend, y],
    ];
    const up: [number, number][] = [
      [end.x - bend, y],
      [end.x, y + bend],
      [end.x, end.y],
    ];
    return {
      wide: false,
      found,
      lines: [
        { key: 'all', kind: 'other', on: !found, d: routePath([...down, [check.x, y]], 16) },
        { key: 'source', kind: 'source', on: found, d: routePath([...down, ...up], 16) },
        {
          key: 'aside',
          kind: 'fail',
          on: found,
          d: found ? `M${edge},${aside.y}H${aside.x - 14}` : '',
        },
        {
          key: 'sign',
          kind: 'fail',
          on: !found,
          d: routePath([[check.x + 16, y], ...up.slice(0, 2), [end.x, end.y - 16]], 16),
        },
      ],
      arrows: [],
      ...distances(y, bend),
    };
  }

  const y = top + 17;
  const bend = 56;
  const [other, lures, transacts] = [y + TRACK, y + 2 * TRACK, y + 3 * TRACK];
  const up: [number, number][] = [
    [end.x - bend, y],
    [end.x, y - bend],
    [end.x, end.y],
  ];
  const down = (to: number): [number, number][] => [
    [left, first.y],
    [left, to - bend],
    [left + bend, to],
  ];
  const drop = aside.y - (y + 4 * TRACK);

  return {
    wide: true,
    found,
    lines: [
      { key: 'others', kind: 'other', on: found, d: `M${edge},${other}H${end.x}` },
      { key: 'all', kind: 'other', on: !found, d: routePath([...down(other), [end.x, other]], 30) },
      { key: 'lures', kind: 'lures', on: true, d: `M${steps[2].x},${lures}H${end.x}` },
      { key: 'transacts', kind: 'transacts', on: true, d: `M${steps[2].x},${transacts}H${end.x}` },
      { key: 'stop', kind: 'stop', on: true, d: `M${end.x},${other - 10}V${transacts + 10}` },
      {
        key: 'aside',
        kind: 'fail',
        on: found,
        d: found
          ? routePath(
              [
                [check.x + 22, aside.y - drop],
                [aside.x - drop, aside.y - drop],
                [aside.x - 11, aside.y - 11],
              ],
              14,
            )
          : '',
      },
      {
        key: 'sign',
        kind: 'fail',
        on: !found,
        d: routePath([[check.x + 21, y], up[0], up[1], [end.x, end.y + 20]], 30),
      },
      { key: 'source', kind: 'source', on: found, d: routePath([...down(y), ...up], 30) },
    ],
    arrows: found
      ? [
          [left, (last.y + y - bend) / 2, 90],
          ...[0, 1, 2].map((i): [number, number, number] => [
            (steps[i].x + steps[i + 1].x) / 2,
            y,
            0,
          ]),
          [end.x, (y - bend + end.y) / 2, -90],
        ]
      : [],
    ...distances(found ? y : other, bend),
  };
}
