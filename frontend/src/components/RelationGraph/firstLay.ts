import type { CSSProperties } from 'react';
import type { MapLayout, Point } from './layout';

/**
 * 一份新分析的图第一次出现时，把线铺一遍：主线先走，走到哪条材料就从哪里岔出去，最后连到各个实体。
 * 之后换页、刷新都直接显示画好的图。
 */

const KEY = 'graytrace-map-laid';

/** 只记最近铺过的那一份，记在这个标签页里，不写进分析结果。存不了就当作铺过了。 */
export function isLaid(analysisId: string): boolean {
  try {
    return sessionStorage.getItem(KEY) === analysisId;
  } catch {
    return true;
  }
}

export function markLaid(analysisId: string) {
  try {
    sessionStorage.setItem(KEY, analysisId);
  } catch {
    // 存不了的浏览器里 isLaid 总是 true，不会走到动画
  }
}

const TRUNK_MS = 300;
const BRANCH_MS = 140;
const RELATION_MS = 200;

/** 每条线什么时候开始画、画多久，按 key 查。总时间和材料多少无关：每一行主线同时走，各用 300 ms。 */
export type LayTiming = Map<string, CSSProperties>;

export function layTiming({ vertical, trunk, branches, lines }: MapLayout): LayTiming {
  const axis = vertical ? 1 : 0;
  const timing: LayTiming = new Map();
  const set = (key: string, start: number, end: number) => timing.set(key, {
    animationDelay: `${Math.round(start)}ms`,
    animationDuration: `${Math.max(1, Math.round(end - start))}ms`,
    // 几段线要首尾接得上，所以都匀速
    animationTimingFunction: 'linear',
  });

  /** 主线走到这一点的时刻。不在主线上的（没有出处的材料）等主线走完 */
  const reachedAt = (point: Point) => {
    const row = trunk.find(([from]) => from[1 - axis] === point[1 - axis]);
    if (!row) return TRUNK_MS;
    const [from, to] = [row[0][axis], row[1][axis]];
    return to === from ? 0 : (TRUNK_MS * (point[axis] - from)) / (to - from);
  };

  trunk.forEach((_, i) => set(`trunk-${i}`, 0, TRUNK_MS));
  for (const { key, points } of branches) {
    const start = reachedAt(points[0]);
    const center = points[points.length - 1][0];
    set(key, start, start + BRANCH_MS);

    // 一串连着好几个实体时，近的先连上，再往外接
    const mine = lines.filter((line) => line.key.startsWith(`${key}-r`));
    const distance = (point: Point) => Math.abs(point[0] - center);
    const reach = Math.max(1, ...mine.map((line) => distance(line.points[line.points.length - 1])));
    const at = (point: Point) => start + BRANCH_MS + (RELATION_MS * distance(point)) / reach;
    for (const line of mine) {
      const [from, to] = [at(line.points[0]), at(line.points[line.points.length - 1])];
      set(line.key, from, to);
      timing.set(`${line.key}-arrow`, { animationDelay: `${Math.round((from + to) / 2)}ms` });
    }
  }
  return timing;
}
