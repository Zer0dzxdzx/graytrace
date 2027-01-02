import { commonColor, findBubbles } from './find';
import { eraseCornerTimes, inkOf, lineHeights, PAGE_PADDING, resample, stretch } from './ink';
import type { Box, Bubble, GrayPage, Pixels } from './types';

/** 一行汉字缩放到这两种高度，各认一遍，服务器拿来互相核对（自制考题上试出来的） */
const READING_HEIGHTS = [28, 34] as const;

const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];

export interface SplitPicture {
  /** bubbles = 一页一条消息；whole = 没找到气泡，整张图当一条 */
  kind: 'bubbles' | 'whole';
  /** 先是全部消息的小字号，再是全部消息的大字号 */
  pages: GrayPage[];
  bubbles: Bubble[];
}

export function splitPicture(
  pixels: Pixels,
  readings: readonly number[] = READING_HEIGHTS,
): SplitPicture {
  const bubbles = findBubbles(pixels);
  const whole: Bubble = {
    x: 0,
    y: 0,
    width: pixels.width,
    height: pixels.height,
    side: 'left',
    fill: [255, 255, 255],
  };
  const parts = bubbles.length > 0 ? bubbles : [{ ...whole, fill: commonColor(pixels) }];
  const inks = parts.map((part) => stretch(inkOf(pixels, part, part.fill)));
  const heights = inks.flatMap((ink, i) => lineHeights(ink, parts[i].width));
  const line = heights.length > 0 ? median(heights) : null;
  if (bubbles.length > 0 && line !== null) eraseCornerTimes(inks, parts, line);
  return {
    kind: bubbles.length > 0 ? 'bubbles' : 'whole',
    bubbles,
    pages: readings.flatMap((target) => {
      const scale = line === null ? 1 : Math.min(4, Math.max(0.2, target / line));
      return parts.map(({ x, y, width, height }, i) => ({
        ...resample(inks[i], width, height, scale),
        source: { x, y, width, height },
      }));
    }),
  };
}

/** 识别结果里的框是按那一页算的，换回原图上的位置 */
export function toPictureBox(box: Box, page: GrayPage): Box {
  return {
    x: page.source.x + (box.x - PAGE_PADDING) / page.scale,
    y: page.source.y + (box.y - PAGE_PADDING) / page.scale,
    width: box.width / page.scale,
    height: box.height / page.scale,
  };
}

/** Tesseract 给的框有时切在字中间。往外放到没有笔画的地方，涂黑才不会露出半个数字 */
export function wholeCharacters(box: Box, page: Pick<GrayPage, 'width' | 'height' | 'data'>): Box {
  const top = Math.max(0, Math.floor(box.y));
  const bottom = Math.min(page.height, Math.ceil(box.y + box.height));
  const reach = Math.round(box.height);
  const blank = (x: number) => {
    for (let y = top; y < bottom; y++) if (page.data[y * page.width + x] < 200) return false;
    return true;
  };
  let left = Math.max(0, Math.floor(box.x));
  let right = Math.min(page.width, Math.ceil(box.x + box.width));
  for (let step = 0; step < reach && left > 0 && !blank(left); step++) left--;
  for (let step = 0; step < reach && right < page.width && !blank(right - 1); step++) right++;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * 这一页有多少笔画没落在认出来的行里。认全了就是 0；
 * Tesseract 偶尔整行跳过又不说，靠这个提醒人去看图。
 */
export function missedInk(page: GrayPage, read: readonly Box[]): number {
  let ink = 0;
  let missed = 0;
  for (let y = 0; y < page.height; y++) {
    for (let x = 0; x < page.width; x++) {
      if (page.data[y * page.width + x] >= 140) continue;
      ink++;
      const covered = read.some(
        (box) =>
          x >= box.x - 6 &&
          x < box.x + box.width + 6 &&
          y >= box.y - 4 &&
          y < box.y + box.height + 4,
      );
      if (!covered) missed++;
    }
  }
  return ink === 0 ? 0 : missed / ink;
}
