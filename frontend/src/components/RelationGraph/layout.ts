import { tallLayout } from './tall';
import { wideLayout } from './wide';

/**
 * 把「材料 → 实体 → 关系」排成一张线路图，只算坐标，不管颜色和文字。
 *
 * 宽屏：材料依次排在一条横的主线上，每条材料的实体排在主线的上方或下方，放不下就另起一行。
 * 手机：主线竖着走，实体都在右边。
 *
 * 任何数据都能画，因为先把关系拆成一个个「中心 + 几支」（见 groups.ts）：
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
  /** 名字和小字的半边多宽，左右的站都让开了 */
  half: number;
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
  /** 宽屏时每一行画到多低 */
  rows: number[];
  /** 主线，每行一段 */
  trunk: Point[][];
  /** 从材料连到实体的线 */
  branches: Array<{ key: string; number: number; points: Point[] }>;
  messages: Message[];
  stations: Station[];
  lines: RelationLine[];
}

/** 名字和下面的小字占多宽，见 text.ts 的 entityWidth */
export type WidthOf = (entityId: string) => number;

/** 窄于这个宽度就竖着排 */
export const TALL_BELOW = 620;
const TALL_MAX = 440;

export function layoutMap(sources: MapSource[], width: number, widthOf: WidthOf): MapLayout {
  return width < TALL_BELOW
    ? tallLayout(sources, Math.min(TALL_MAX, Math.max(260, width)), widthOf)
    : wideLayout(sources, width, widthOf);
}
