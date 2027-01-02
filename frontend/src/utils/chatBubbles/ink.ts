import { distance, luminance } from './color';
import type { Box, Bubble, GrayPage, Pixels, Rgb } from './types';

/** 每一页四周留的白边 */
export const PAGE_PADDING = 16;

/** 裁下来的一块，只剩「离底色多远」：0 是底色，255 是最深的笔画 */
export function inkOf({ width, data }: Pixels, box: Box, fill: Rgb): Uint8Array {
  const ink = new Uint8Array(box.width * box.height);
  for (let y = 0; y < box.height; y++) {
    const row = y * box.width;
    const at = (x: number) => ((box.y + y) * width + box.x + x) * 4;
    const isFill = (x: number) =>
      distance([data[at(x)], data[at(x) + 1], data[at(x) + 2]], fill) <= 12;
    // 圆角外面露出来的是聊天背景，不是字
    let from = 0;
    let to = box.width - 1;
    while (from < box.width && !isFill(from)) from++;
    while (to > from && !isFill(to)) to--;
    const base = luminance(...fill);
    for (let x = from; x <= to; x++) {
      const i = at(x);
      ink[row + x] = Math.min(255, Math.abs(luminance(data[i], data[i + 1], data[i + 2]) - base));
    }
  }
  return ink;
}

/** 把最深的笔画拉到 255。取 99.5% 那一档，免得一两个噪点说了算 */
export function stretch(ink: Uint8Array): Uint8Array {
  const histogram = new Uint32Array(256);
  for (const value of ink) histogram[value]++;
  let left = ink.length * 0.005;
  let peak = 255;
  while (peak > 1 && (left -= histogram[peak]) > 0) peak--;
  const gain = 255 / Math.max(40, peak);
  return ink.map((value) => Math.min(255, value * gain));
}

/** 每行字有多高：把有笔画的像素行连成段 */
export function lineHeights(ink: Uint8Array, width: number): number[] {
  const heights: number[] = [];
  let run = 0;
  for (let at = 0; at <= ink.length; at += width) {
    let dark = 0;
    for (let x = 0; at < ink.length && x < width; x++) if (ink[at + x] > 110) dark++;
    if (dark >= 2) run++;
    else {
      if (run >= 7) heights.push(run);
      run = 0;
    }
  }
  return heights;
}

/**
 * 有的聊天软件把时间放在气泡右下角，认出来会粘在句子后面。
 * 特征是：在最右下、和正文隔开一截、字比正文矮得多（同字号的数字也有正文七成多高）。
 */
function cornerTime(ink: Uint8Array, width: number, line: number): Box | null {
  const height = ink.length / width;
  const inked = (x: number, y: number) => ink[y * width + x] > 60;
  let bottom = height - 1;
  while (bottom > 0 && !Array.from({ length: width }, (_, x) => x).some((x) => inked(x, bottom)))
    bottom--;
  const top = Math.max(0, Math.round(bottom - line * 1.2));
  const columnHasInk = (x: number) => {
    for (let y = top; y <= bottom; y++) if (inked(x, y)) return true;
    return false;
  };
  let right = width - 1;
  while (right > 0 && !columnHasInk(right)) right--;
  let left = right;
  let blank = 0;
  for (let x = right; x >= 0 && blank < line * 0.45; x--) {
    if (columnHasInk(x)) {
      left = x;
      blank = 0;
    } else blank++;
  }
  if (blank < line * 0.45 && left > 0) return null;
  let first = bottom;
  for (let y = bottom; y >= top; y--) {
    for (let x = left; x <= right; x++) {
      if (inked(x, y)) {
        first = y;
        break;
      }
    }
  }
  const wide = right - left + 1;
  const high = bottom - first + 1;
  if (high >= line * 0.68 || wide < line * 1.1 || wide > line * 4) return null;
  return { x: left, y: first, width: wide, height: high };
}

/** 每个气泡都有，才是时间；只有一条有，可能是别的内容，不动 */
export function eraseCornerTimes(inks: Uint8Array[], parts: Bubble[], line: number): void {
  const times = inks.map((ink, i) => cornerTime(ink, parts[i].width, line));
  const found = times.filter((time) => time !== null).length;
  if (found < 2 || found * 2 < inks.length) return;
  times.forEach((time, i) => {
    if (!time) return;
    const { width } = parts[i];
    for (let y = time.y; y < time.y + time.height; y++)
      inks[i].fill(0, y * width + time.x, y * width + time.x + time.width);
  });
}

/** 缩小时取平均，放大时线性插值；结果是白底黑字，四周留白 */
export function resample(
  ink: Uint8Array,
  width: number,
  height: number,
  scale: number,
): Omit<GrayPage, 'source'> {
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const outWidth = w + PAGE_PADDING * 2;
  const outHeight = h + PAGE_PADDING * 2;
  const data = new Uint8Array(outWidth * outHeight).fill(255);
  const reach = Math.max(1, 1 / scale);
  const weights = (size: number, limit: number) =>
    Array.from({ length: size }, (_, i) => {
      const centre = (i + 0.5) / scale - 0.5;
      const list: [number, number][] = [];
      let total = 0;
      for (let s = Math.ceil(centre - reach); s <= Math.floor(centre + reach); s++) {
        const weight = 1 - Math.abs(s - centre) / reach;
        if (weight <= 0) continue;
        total += weight;
        list.push([Math.min(limit - 1, Math.max(0, s)), weight]);
      }
      return list.map(([s, weight]) => [s, weight / total] as const);
    });
  const across = weights(w, width);
  const down = weights(h, height);
  const rows = new Float32Array(w * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (const [s, weight] of across[x]) sum += ink[y * width + s] * weight;
      rows[y * w + x] = sum;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (const [s, weight] of down[y]) sum += rows[s * w + x] * weight;
      data[(y + PAGE_PADDING) * outWidth + x + PAGE_PADDING] = 255 - Math.round(sum);
    }
  }
  return { width: outWidth, height: outHeight, data, scale };
}
