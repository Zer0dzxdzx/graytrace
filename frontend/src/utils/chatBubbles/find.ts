import { distance } from './color';
import type { Bubble, Pixels, Rgb } from './types';

/** 竖图缩到 260 格宽：手机截图里一格约 1.5 个点，单行气泡还有二十多格高 */
const PORTRAIT_COLUMNS = 260;
const LANDSCAPE_COLUMNS = 640;
/** 小图也不切得更细，不然一个大字的笔画就够得上气泡的尺寸 */
const MIN_CELL = 1.5;
/** 同一块底色允许的色差。微信的灰底和白气泡只差 18，不能太宽 */
const SAME_COLOR = 6;
const MIN_COLUMNS = 14;
const MIN_ROWS = 9;
const MIN_FILL = 0.38;
const FULL_WIDTH = 0.94;
const AVATAR_MAX = 40;
/** 气泡旁边至少有这么多格别的颜色，才算有头像 */
const AVATAR_INK = 120;
/** 气泡尖角最多伸出去几格 */
const MAX_TAIL = 8;
const CLEAR_EDGE = 8;

interface Grid {
  columns: number;
  rows: number;
  cell: number;
  colors: Rgb[];
}

/** 每格取平均色。平均以后 JPEG 的噪点基本没了，文字变成灰 */
function toGrid({ width, height, data }: Pixels): Grid {
  const columns = Math.max(
    1,
    Math.min(Math.floor(width / MIN_CELL), width > height ? LANDSCAPE_COLUMNS : PORTRAIT_COLUMNS),
  );
  const cell = width / columns;
  const rows = Math.max(1, Math.round(height / cell));
  const colors: Rgb[] = [];
  for (let row = 0; row < rows; row++) {
    const y0 = Math.min(height - 1, Math.floor(row * cell));
    const y1 = Math.min(height, Math.max(y0 + 1, Math.floor((row + 1) * cell)));
    for (let column = 0; column < columns; column++) {
      const x0 = Math.floor(column * cell);
      const x1 = Math.min(width, Math.max(x0 + 1, Math.floor((column + 1) * cell)));
      let r = 0;
      let g = 0;
      let b = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const at = (y * width + x) * 4;
          r += data[at];
          g += data[at + 1];
          b += data[at + 2];
        }
      }
      const count = (y1 - y0) * (x1 - x0);
      colors.push([r / count, g / count, b / count]);
    }
  }
  return { columns, rows, cell, colors };
}

interface Region {
  left: number;
  top: number;
  right: number;
  bottom: number;
  cells: number;
  fill: Rgb;
}

/** 同色连成的片。只从「四周都同色」的格子出发，不然会从气泡的虚边出发，把里外连成一片 */
function flatRegions({ columns, rows, colors }: Grid): Region[] {
  const seen = new Uint8Array(columns * rows);
  const regions: Region[] = [];
  const flat = (at: number) => {
    const column = at % columns;
    if (column === 0 || column === columns - 1 || at < columns || at >= columns * (rows - 1))
      return false;
    return [at - 1, at + 1, at - columns, at + columns].every(
      (near) => distance(colors[near], colors[at]) <= 3,
    );
  };
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || !flat(start)) continue;
    const fill = colors[start];
    const region: Region = { left: columns, top: rows, right: 0, bottom: 0, cells: 0, fill };
    const queue = [start];
    seen[start] = 1;
    while (queue.length > 0) {
      const at = queue.pop()!;
      const column = at % columns;
      const row = (at - column) / columns;
      region.cells++;
      region.left = Math.min(region.left, column);
      region.right = Math.max(region.right, column + 1);
      region.top = Math.min(region.top, row);
      region.bottom = Math.max(region.bottom, row + 1);
      const visit = (near: number) => {
        if (!seen[near] && distance(colors[near], fill) <= SAME_COLOR) {
          seen[near] = 1;
          queue.push(near);
        }
      };
      if (column > 0) visit(at - 1);
      if (column < columns - 1) visit(at + 1);
      if (row > 0) visit(at - columns);
      if (row < rows - 1) visit(at + columns);
    }
    regions.push(region);
  }
  return regions;
}

/**
 * 气泡的四条边是直的。从外往里找第一条大半都是底色的直线，顺手去掉微信气泡侧面的小尖角；
 * 找不到就不是气泡，多半是聊天壁纸上的花纹。
 */
function straighten({ columns, rows, colors }: Grid, region: Region): Region | null {
  const isFill = (row: number, column: number) =>
    distance(colors[row * columns + column], region.fill) <= SAME_COLOR;
  const share = (from: number, to: number, test: (at: number) => boolean) => {
    let hit = 0;
    for (let at = from; at < to; at++) if (test(at)) hit++;
    return hit / Math.max(1, to - from);
  };
  const { left, top, right, bottom } = region;
  const edge = (start: number, step: 1 | -1, full: (at: number) => number) => {
    for (let moved = 0; moved < MAX_TAIL; moved++)
      if (full(start + moved * step) >= 0.6) return start + moved * step;
    return null;
  };
  const column = (at: number) => share(top, bottom, (row) => isFill(row, at));
  const row = (at: number) => share(left, right, (x) => isFill(at, x));
  const newLeft = edge(left, 1, column);
  const newRight = edge(right - 1, -1, column);
  const newTop = edge(top, 1, row);
  const newBottom = edge(bottom - 1, -1, row);
  if (newLeft === null || newRight === null || newTop === null || newBottom === null) return null;
  // 边外面得是另一种颜色。渐变壁纸上也能连出一大片，但它的边是慢慢变的
  const outside = (r: number, x: number) =>
    r < 0 ||
    x < 0 ||
    r >= rows ||
    x >= columns ||
    distance(colors[r * columns + x], region.fill) >= CLEAR_EDGE;
  const clear = [
    share(newTop, newBottom, (r) => outside(r, left - 3)),
    share(newTop, newBottom, (r) => outside(r, right + 2)),
    share(newLeft, newRight, (x) => outside(top - 3, x)),
    share(newLeft, newRight, (x) => outside(bottom + 2, x)),
  ];
  if (clear.some((value) => value < 0.7)) return null;
  return { ...region, left: newLeft, right: newRight + 1, top: newTop, bottom: newBottom + 1 };
}

/** 里面有没有字。空的输入框也是一块白，不能当气泡 */
function hasInk({ columns, colors }: Grid, region: Region): boolean {
  let ink = 0;
  for (let row = region.top + 2; row < region.bottom - 2; row++) {
    for (let column = region.left + 2; column < region.right - 2; column++) {
      if (distance(colors[row * columns + column], region.fill) > 40 && ++ink >= 6) return true;
    }
  }
  return false;
}

/**
 * 长消息两头都快顶到边，光看离哪边近会认反。
 * 先看头像在哪边；没有头像，就看它跟别的气泡是左边对齐还是右边对齐。
 */
function sideOf({ columns, colors }: Grid, region: Region, all: readonly Region[]): Bubble['side'] {
  const inkBetween = (from: number, to: number, background: number) => {
    let ink = 0;
    for (let row = region.top; row < region.bottom; row++) {
      for (let x = from; x < to; x++) {
        if (distance(colors[row * columns + x], colors[row * columns + background]) > 25) ink++;
      }
    }
    return ink;
  };
  const before = inkBetween(0, region.left - 3, Math.max(0, region.left - 3));
  const after = inkBetween(region.right + 3, columns, Math.min(columns - 1, region.right + 2));
  if (
    Math.max(before, after) >= AVATAR_INK &&
    Math.max(before, after) > 3 * Math.min(before, after)
  ) {
    return before > after ? 'left' : 'right';
  }
  const lefts = all.filter((other) => Math.abs(other.left - region.left) <= 2).length;
  const rights = all.filter((other) => Math.abs(other.right - region.right) <= 2).length;
  if (lefts !== rights) return lefts > rights ? 'left' : 'right';
  return region.left <= columns - region.right ? 'left' : 'right';
}

export function findBubbles(pixels: Pixels): Bubble[] {
  const grid = toGrid(pixels);
  const wide = (r: Region) => r.right - r.left;
  const high = (r: Region) => r.bottom - r.top;
  const found = flatRegions(grid)
    .filter(
      (r) =>
        wide(r) >= MIN_COLUMNS &&
        high(r) >= MIN_ROWS &&
        wide(r) < grid.columns * FULL_WIDTH &&
        r.cells >= wide(r) * high(r) * MIN_FILL,
    )
    .map((r) => straighten(grid, r))
    .filter((r) => r !== null)
    .filter((r) => hasInk(grid, r));

  const inside = (a: Region, b: Region) =>
    a !== b && b.left <= a.left && b.top <= a.top && b.right >= a.right && b.bottom >= a.bottom;
  const outer = found.filter((r) => !found.some((other) => inside(r, other)));

  // 头像是方的、贴着边，旁边紧挨着气泡
  const isAvatar = (r: Region) => {
    if (wide(r) > AVATAR_MAX || Math.abs(wide(r) - high(r)) > 3) return false;
    return outer.some((other) => {
      if (other === r || Math.abs(other.top - r.top) > 18) return false;
      const gap = Math.max(other.left - r.right, r.left - other.right);
      const nearerEdge =
        Math.min(r.left, grid.columns - r.right) < Math.min(other.left, grid.columns - other.right);
      return gap >= 1 && gap <= 16 && nearerEdge;
    });
  };

  const bubbles = outer
    .filter((r) => !isAvatar(r))
    .sort((a, b) => a.top - b.top || a.left - b.left);
  return bubbles.map((r) => {
    const x = Math.floor(r.left * grid.cell);
    const y = Math.floor(r.top * grid.cell);
    return {
      x,
      y,
      width: Math.min(pixels.width, Math.ceil(r.right * grid.cell)) - x,
      height: Math.min(pixels.height, Math.ceil(r.bottom * grid.cell)) - y,
      side: sideOf(grid, r, bubbles),
      fill: r.fill,
    };
  });
}

/** 整张图最常见的颜色，没有气泡时当底色用 */
export function commonColor(pixels: Pixels): Rgb {
  const counts = new Map<number, number>();
  const { colors } = toGrid(pixels);
  for (const [r, g, b] of colors) {
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const top = [...counts].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  return colors.find(([r, g, b]) => (((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)) === top)!;
}
