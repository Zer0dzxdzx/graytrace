export interface Pixels {
  width: number;
  height: number;
  /** RGBA，和 ImageData.data 一样 */
  data: Uint8ClampedArray;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Bubble extends Box {
  /** 气泡靠哪一边；右边多半是截图的人自己说的 */
  side: 'left' | 'right';
  /** 气泡底色 */
  fill: Rgb;
}

/** 一页灰度图，外加它在原图上的位置，识别结果靠它换算回去 */
export interface GrayPage {
  width: number;
  height: number;
  data: Uint8Array;
  source: Box;
  scale: number;
}

export type Rgb = readonly [number, number, number];
