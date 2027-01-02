import type { Rgb } from './types';

export const luminance = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;

/** 明暗差按原样算，色调差打四折：JPEG 压得狠时，同一个绿气泡里蓝色会上下跳三十，明暗却不怎么变 */
export function distance(a: Rgb, b: Rgb): number {
  const light = luminance(...a) - luminance(...b);
  const red = a[0] - b[0] - light;
  const blue = a[2] - b[2] - light;
  return Math.max(Math.abs(light), Math.abs(red) * 0.4, Math.abs(blue) * 0.4);
}
