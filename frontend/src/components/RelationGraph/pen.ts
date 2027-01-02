import { READABLE } from './fit';
import type { MapLayout, Message } from './layout';
import { NAME_SIZE } from './text';

/** 图缩到这么大时，线画多粗、字写多大。 */
export interface Pen {
  /** 线有多粗、站的半径 */
  line: number;
  r: number;
  /** 小字的字号，跟着缩放变，屏幕上不小于 13px */
  small: number;
  /** 看全图时编号的字号，屏幕上也是 13px */
  number: number;
  /** 手指要点得中，每一处至少这么高 */
  touch: number;
  /** 缩得太小，字放不下，只写编号 */
  isOverview: boolean;
}

export function penFor({ vertical }: MapLayout, scale: number): Pen {
  const isOverview = scale < READABLE - 0.005;
  const usual = vertical ? 10 : 12;
  return {
    line: isOverview ? 16 : usual,
    r: isOverview ? 17 : usual,
    small: Math.min(NAME_SIZE, Math.max(14, 13 / scale)),
    number: 13 / scale,
    touch: vertical ? 46 / scale : 34,
    isOverview,
  };
}

/** 「材料 3」写多大、写在哪里。看全图时只写编号。 */
export function messageName(item: Message, { r, number: size, isOverview }: Pen) {
  const { number, from, label } = item;
  const isBelow = label.anchor === 'middle' && label.y > from[1];
  if (!isOverview) return { name: `材料 ${number}`, size: NAME_SIZE, y: label.y };
  return { name: String(number), size, y: isBelow ? from[1] + r + 8 + size * 0.75 : label.y };
}
