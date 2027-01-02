import { ARRIVE, BRAKE, canMove, watchScenes } from '../../components/Marks/motion';
import type { Drawing, Line, Station } from './drawing';

/*
 * 首页的动效只讲一件事：线从原文铺到结论。
 * 元素平时就是画完的样子，动画只在播放期间盖在上面，放完或中断都不留痕迹。
 * 首屏的线用 Web Animations 播，时刻从线长算出来；下面几节用 Welcome.css 里的关键帧，由 playScenes 决定什么时候开始。
 */

export interface Track {
  el: Element;
  frames: Keyframe[];
  at: number;
  ms: number;
  easing?: string;
}

interface Playing {
  /** 先停在第一帧，等 begin() */
  wait?: boolean;
  /** 放完了，或者被换掉、停掉的时候叫一次 */
  over?: () => void;
}

export interface Stage {
  /** 换上一组新动画，正在放的立刻停掉。 */
  play: (score: () => Track[], playing?: Playing) => void;
  begin: () => void;
  /** 版面变了：按已经放了多久，用新的位置重排。 */
  refresh: () => void;
  stop: () => void;
}

/** 一个台子上同一时间只放一组动画。 */
export function createStage(): Stage {
  let run: { score: () => Track[]; began: number | null; over?: () => void } | null = null;
  let playing: Animation[] = [];

  const clear = () => {
    playing.forEach((animation) => animation.cancel());
    playing = [];
  };
  const end = () => {
    const ended = run;
    run = null;
    ended?.over?.();
  };
  const refresh = () => {
    if (!run) return;
    clear();
    const current = run;
    const elapsed = current.began === null ? 0 : performance.now() - current.began;
    playing = current
      .score()
      .map(({ el, frames, at, ms, easing }) =>
        el.animate(frames, { delay: at - elapsed, duration: ms, easing, fill: 'backwards' }),
      );
    if (current.began === null) {
      playing.forEach((animation) => animation.pause());
      return;
    }
    Promise.all(playing.map((animation) => animation.finished)).then(
      () => {
        if (run === current) end();
      },
      () => undefined,
    );
  };

  return {
    play: (score, { wait = false, over } = {}) => {
      end();
      run = { score, over, began: wait ? null : performance.now() };
      refresh();
    },
    begin: () => {
      if (!run) return;
      run.began = performance.now();
      refresh();
    },
    refresh,
    stop: () => {
      clear();
      end();
    },
  };
}

/* ---------- 一支笔 ---------- */

/** 笔走的一段：用多久，从多快匀变到多快，单位是像素每毫秒。只用匀变速，下面的时刻才算得准。 */
interface Leg {
  ms: number;
  from: number;
  to: number;
}

type Shown = [offset: number, length: number, easing?: string];

/** 匀变速走出来是二次曲线，正好能写成一条 cubic-bezier。减到 0 停住的就是 BRAKE。 */
function glide(from: number, to: number) {
  const slope = (2 * from) / (from + to);
  return `cubic-bezier(0.333, ${slope / 3}, 0.667, ${(1 + slope) / 3})`;
}

function pen(start: number, legs: Leg[]) {
  let [at, gone] = [start, 0];
  const laps = legs.map((leg) => {
    const lap = { ...leg, at, gone };
    at += leg.ms;
    gone += (leg.ms * (leg.from + leg.to)) / 2;
    return lap;
  });
  /** 走到这个距离是什么时候，那时多快 */
  const pass = (distance: number) => {
    const lap = laps.filter((each) => each.gone <= distance).pop() ?? laps[0];
    const done = Math.max(0, distance - lap.gone);
    const speed = Math.sqrt(Math.max(0, lap.from ** 2 + (2 * done * (lap.to - lap.from)) / lap.ms));
    return { speed, time: lap.at + (done && (2 * done) / (lap.from + speed)) };
  };
  return {
    time: (distance: number) => pass(distance).time,
    /** 走过 from 到 to 这一截：什么时候出发，用多久，中间怎么快慢 */
    run: (from: number, to: number) => {
      const stops = [
        from,
        ...laps.map((lap) => lap.gone).filter((each) => each > from && each < to),
        to,
      ];
      const passed = stops.map(pass);
      const begin = passed[0].time;
      const ms = passed[passed.length - 1].time - begin;
      return {
        at: begin,
        ms,
        shown: stops.map(
          (distance, i): Shown => [
            (passed[i].time - begin) / ms,
            distance - from,
            passed[i + 1] && glide(passed[i].speed, passed[i + 1].speed),
          ],
        ),
      };
    },
  };
}

/** 线从起点露出多长，随时间变。 */
function reveal(
  el: SVGPathElement,
  at: number,
  ms: number,
  shown: Shown[],
  total = el.getTotalLength(),
): Track {
  return {
    el,
    at,
    ms,
    frames: shown.map(([offset, length, easing = 'linear']) => ({
      offset,
      easing,
      visibility: 'visible',
      strokeDasharray: `${total} ${total}`,
      strokeDashoffset: total - length,
    })),
  };
}

/** 一直是这个样子，到时候一下换成样式表里的样子。 */
const hold = (el: Element, ms: number, look: Keyframe): Track => ({
  el,
  at: 0,
  ms,
  frames: [look, look],
});

const lineOf = (root: Element, key: Line['key']) =>
  root.querySelector<SVGPathElement>(`[data-line='${key}']`)!;
const maskOf = (root: Element, key: Line['key']) =>
  root.querySelector<SVGPathElement>(`[data-mask='${key}']`)!;

/** 虚线靠遮罩露出来，虚线本身的格子不动。 */
function dashes(
  root: Element,
  key: Line['key'],
  at: number,
  ms: number,
  shown: (total: number) => Shown[],
): Track[] {
  const mask = maskOf(root, key);
  const visible = { visibility: 'visible' };
  return [
    reveal(mask, at, ms, shown(mask.getTotalLength())),
    { el: lineOf(root, key), at, ms, frames: [visible, visible] },
  ];
}

/** 路过的站多久合上 */
const CLOSE = 180;

/** 这一站先是灰的，线到了，才从线进来的那一侧往两边着墨，合成一圈。四步那几站同时放大到位。 */
function ink(root: Element, stations: Station[], when: (station: Station) => number): Track[] {
  const marks = root.querySelectorAll('.gt-stops .gt-ring, .gt-pill, i.gt-terminus');
  const strokes = root.querySelectorAll<SVGPathElement>('.gt-ink');
  return stations.flatMap((station, i) => {
    const at = when(station);
    if (at < 0) return [];
    const [mark, stroke] = [marks[i], strokes[i]];
    const half = stroke.getTotalLength() / 2;
    // 路过的站一碰就黑，最后一圈合得慢一点
    const [ms, easing] = station.kind === 'end' ? [240, BRAKE] : [CLOSE, ARRIVE];
    return [
      hold(mark, at + ms, { borderColor: 'var(--rule)' }),
      reveal(
        stroke,
        at,
        ms,
        [
          [0, 0, easing],
          [1, half],
        ],
        half,
      ),
      ...(station.kind === 'pill'
        ? [mark, stroke].map((el) => ({
            el,
            at,
            ms,
            easing,
            frames: [{ transform: 'scale(0.86)' }, { transform: 'none' }],
          }))
        : []),
    ];
  });
}

/** 叉分两笔画。 */
const STRIKE = 90;
const strike = (cross: Element, at: number): Track[] =>
  Array.from(cross.querySelectorAll('path'), (path, i) =>
    reveal(path, at + i * STRIKE, STRIKE, [
      [0, 0],
      [1, path.getTotalLength()],
    ]),
  );

/** 虚线从质检出来，越走越慢，停在叉前面，然后画上叉。 */
function fail(root: Element, key: 'aside' | 'sign', at: number, ms: number): Track[] {
  const cross = root.querySelector(key === 'sign' ? '.gt-terminus' : '.gt-aside__cross')!;
  return [
    ...dashes(root, key, at, ms, (total) => [
      [0, 0, BRAKE],
      [1, total],
    ]),
    // 叉有白底，会在「没有依据」的框上留一个缺口，画叉之前先不露
    hold(cross, at + ms, { visibility: 'hidden' }),
    ...strike(cross, at + ms),
  ];
}

/* ---------- 首屏的几组动画 ---------- */

/** 每条线此刻露出了几分之几。换结论时从这里往回收，不管上一次放到哪。 */
export type Parts = Partial<Record<Line['key'], number>>;

export function shownParts(root: Element): Parts {
  const parts: Parts = {};
  (['others', 'all', 'sign', 'source'] as const).forEach((key) => {
    const line = root.querySelector(`[data-line='${key}']`);
    if (!line || getComputedStyle(line).visibility === 'hidden') return;
    const { strokeDasharray, strokeDashoffset } = getComputedStyle(
      root.querySelector(`[data-mask='${key}']`) ?? line,
    );
    const total = parseFloat(strokeDasharray);
    parts[key] = total ? Math.max(0, 1 - parseFloat(strokeDashoffset) / total) : 1;
  });
  return parts;
}

interface Laying {
  start: number;
  /** 从第一处原文到最后一处用多久。慢慢走，看得出线是从这几句话出发的 */
  quotes: number;
  /** 从那里到头用多久 */
  rest: number;
  /** 要重新着墨的是哪几步 */
  steps: Station[];
}

/** 起步加速和最后刹车各占后一程的几成时间 */
const [GAIN, SLOW] = [0.12, 0.5];

/** 领头的线先收回 parts 里露出的部分，再重新铺到头，经过哪一站，哪一站着墨。 */
function lay(
  root: HTMLElement,
  { found, stations }: Drawing,
  { start, quotes, rest, steps }: Laying,
  parts: Parts,
) {
  const lead = lineOf(root, found ? 'source' : 'all');
  const total = lead.getTotalLength();
  const terminus = root.querySelector<HTMLElement>('.gt-terminus')!;
  // 终点那一站有一圈白边，线走到白边就看不见了，在那里收住
  const length = total - (found ? terminus.offsetWidth / 2 + 5 : 0);
  const last = Math.max(
    ...stations.filter(({ kind }) => kind === 'ring').map(({ distance }) => distance),
  );

  const slow = last / quotes;
  const fast = ((length - last) / rest - (GAIN * slow) / 2) / (1 - GAIN / 2 - SLOW / 2);
  const hand = pen(start, [
    { ms: quotes, from: slow, to: slow },
    { ms: GAIN * rest, from: slow, to: fast },
    { ms: (1 - GAIN - SLOW) * rest, from: fast, to: fast },
    { ms: SLOW * rest, from: fast, to: 0 },
  ]);
  const all = start + quotes + rest;
  const { shown } = hand.run(0, length);
  const touch = ({ distance, width }: Station) => hand.time(distance - width / 2);

  return {
    hand,
    /** 质检那一站合上的时刻。ARRIVE 收尾很慢，最后 30 ms 看上去已经合上了 */
    checked: touch(stations.filter(({ kind }) => kind === 'pill')[3]) + CLOSE - 30,
    tracks: [
      reveal(
        lead,
        0,
        all,
        [
          [0, (parts[found ? 'source' : 'all'] ?? 0) * total],
          ...shown.map(
            ([offset, ...how]): Shown => [(start + offset * (all - start)) / all, ...how],
          ),
        ],
        total,
      ),
      ...ink(root, stations, (station) => {
        if (station.kind === 'end') return all;
        return station.kind === 'ring' || steps.includes(station) ? touch(station) : -1;
      }),
    ],
  };
}

/** 和领头的线并排的一条：领头的走到 begin，它从自己的起点跟上，一样快慢。 */
function follow(
  root: Element,
  hand: ReturnType<typeof pen>,
  key: Line['key'],
  begin: number,
): Track {
  const line = lineOf(root, key);
  const total = line.getTotalLength();
  const { at, ms, shown } = hand.run(begin, begin + total);
  return reveal(line, at, ms, shown, total);
}

/**
 * 打开首页：蓝线从第一处原文铺到结论，其他线从各自真正开始的地方跟上，最后合上结论那一圈。
 * aside = 反例那个叉也在第一屏里，质检那一站合上以后，虚线从那里出来。
 */
export function opening(root: HTMLElement, drawing: Drawing, aside: boolean): Track[] {
  const { wide, begins, stations } = drawing;
  const pace = wide ? { quotes: 400, rest: 860 } : { quotes: 320, rest: 620 };
  const { hand, checked, tracks } = lay(
    root,
    drawing,
    { start: 200, ...pace, steps: stations },
    {},
  );
  if (!wide) return tracks;

  const stop = lineOf(root, 'stop');
  tracks.push(
    follow(root, hand, 'others', begins.others),
    follow(root, hand, 'lures', begins.relations),
    follow(root, hand, 'transacts', begins.relations),
    reveal(stop, hand.time(begins.end), 120, [
      [0, 0],
      [1, stop.getTotalLength()],
    ]),
  );
  if (aside) tracks.push(...fail(root, 'aside', checked, 170));
  return tracks;
}

/**
 * 换一条结论。蓝线一直在，不收也不重画，否则整屏最显眼的线会闪一下：只有一小段白线从原文跑到结论。
 * 选了反例，蓝线才收走；从反例回来，蓝线再铺上。底下的浅色线全程都在。wasFound = 换之前那条有依据。
 */
export function changing(
  root: HTMLElement,
  drawing: Drawing,
  parts: Parts,
  wasFound: boolean,
): Track[] {
  const { found, wide } = drawing;
  const source = lineOf(root, 'source');
  const total = source.getTotalLength();

  if (!found) {
    const back = 240;
    return [
      reveal(
        source,
        0,
        back,
        [
          [0, (parts.source ?? 1) * total],
          [1, 0],
        ],
        total,
      ),
      ...fail(root, 'sign', back - 60, 300),
    ];
  }

  if (wasFound) {
    const drawn = parts.source ?? 1;
    // 开场还没放完就换了，从画到的地方接着画完
    if (drawn < 1)
      return [
        reveal(
          source,
          0,
          400,
          [
            [0, drawn * total, BRAKE],
            [1, total],
          ],
          total,
        ),
      ];
    const piece = wide ? 80 : 40;
    const look = { visibility: 'visible', strokeDasharray: `${piece} ${total}` };
    return [
      {
        el: root.querySelector('.gt-line--pulse')!,
        at: 0,
        ms: 640,
        easing: BRAKE,
        frames: [
          { ...look, strokeDashoffset: piece },
          { ...look, strokeDashoffset: -total },
        ],
      },
    ];
  }

  // 从反例回来。蓝线还没收完的，先收完再铺
  const { hand, checked, tracks } = lay(
    root,
    drawing,
    { start: parts.source ? 120 : 0, quotes: 240, rest: 420, steps: [] },
    parts,
  );
  const arrived = Math.max(...tracks.map(({ at, ms }) => at + ms));
  tracks.push(hold(lineOf(root, 'all'), arrived, { visibility: 'visible' }));
  if (parts.sign)
    tracks.push(
      ...dashes(root, 'sign', 0, 150, (length) => [
        [0, parts.sign! * length],
        [1, 0],
      ]),
    );
  // 旁边那句反例也重新接到质检上
  if (wide) tracks.push(...fail(root, 'aside', Math.max(checked, hand.time(0)), 120));
  return tracks;
}

/** 看依据：一小段白线从结论沿原路跑回原文，到了原文慢下来，跑到哪一处，哪一处亮起来。 */
export function tracing(root: HTMLElement, { wide, stations }: Drawing): Track[] {
  const piece = wide ? 80 : 40;
  const pulse = root.querySelector<SVGPathElement>('.gt-line--pulse')!;
  const total = pulse.getTotalLength();
  const quotes = stations.filter(({ kind }) => kind === 'ring');
  const last = quotes[quotes.length - 1].distance;

  const back = 340;
  const slow = last / (75 * (quotes.length - 1));
  const hand = pen(0, [
    { ms: back, from: (2 * (total - last)) / back - slow, to: slow },
    { ms: (last + piece) / slow, from: slow, to: slow },
  ]);
  const { ms, shown } = hand.run(0, total + piece);
  return [
    {
      el: pulse,
      at: 0,
      ms,
      frames: shown.map(([offset, gone, easing]) => ({
        offset,
        easing,
        visibility: 'visible',
        strokeDasharray: `${piece} ${total}`,
        strokeDashoffset: piece + gone,
      })),
    },
    // 一下就亮，不慢慢变色：蓝底上的蓝字读不出来
    ...Array.from(root.querySelectorAll('.gt-stops li'), (li, i) =>
      Array.from(li.querySelectorAll('mark'), (mark) =>
        hold(mark, hand.time(total - quotes[i].distance), {
          background: 'transparent',
          color: 'var(--blue)',
        }),
      ),
    ).flat(),
  ];
}

/** 反例的叉不在第一屏里，看到它的时候再放。 */
export const failing = (root: HTMLElement) => fail(root, 'aside', 0, 420);

/* ---------- 下面几节：看得见才放，只放一次 ---------- */

/** 每一节放完过没有。整个页面只算一次，换语言、从工作台回来都不重放。 */
const seen = new Set<number>();

/** 首屏开场放完的时刻。没有开场要放，就是马上。 */
let opened: Promise<void> = Promise.resolve();

/** 首屏开场要放了，别的先等着，眼睛一次只看一处。放完叫一下返回的函数。 */
export function holdScenes(): () => void {
  let release = () => {};
  opened = new Promise((resolve) => {
    release = resolve;
  });
  return release;
}

export const afterOpening = (next: () => void) => void opened.then(next);

/**
 * 给看得见的一节加上 data-play，Welcome.css 里的关键帧就开始放；放完去掉，回到平时的样子。
 * 要重放：先去掉这个属性，再设成 run。
 */
export function playScenes(root: Element): () => void {
  if (!canMove()) return () => undefined;
  const scenes = Array.from(
    root.querySelectorAll<HTMLElement>(
      '#working, .gt-pair > li, .gt-tagged, .gt-relation, .gt-slang ul',
    ),
  );
  let free = false;
  /** 该放了，但是开场还没放完 */
  const due = new Set<Element>();

  const start = (el: Element) => {
    el.setAttribute('data-play', 'run');
    void Promise.allSettled(
      el.getAnimations({ subtree: true }).map((animation) => animation.finished),
    ).then((all) => {
      // 放到一半就滚走的不算看过，下次从头放
      if (all.some(({ status }) => status === 'rejected')) return;
      seen.add(scenes.indexOf(el as HTMLElement));
      el.removeAttribute('data-play');
    });
  };
  const stop = watchScenes(scenes, (el, cue) => {
    // 四步左边的线跟着滚动走，这一节在屏幕里时才接上
    if (el.id === 'working') return void el.toggleAttribute('data-live', cue !== 'over');
    due.delete(el);
    if (cue === 'over') return el.removeAttribute('data-play');
    if (seen.has(scenes.indexOf(el as HTMLElement))) return;
    if (cue === 'run' && free) return start(el);
    el.setAttribute('data-play', 'ready');
    if (cue === 'run') due.add(el);
  });
  afterOpening(() => {
    free = true;
    due.forEach(start);
    due.clear();
  });
  return () => {
    stop();
    due.clear();
    scenes.forEach((el) => el.removeAttribute('data-play'));
  };
}
