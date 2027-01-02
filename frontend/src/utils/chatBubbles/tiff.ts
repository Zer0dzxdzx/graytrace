import type { GrayPage } from './types';

/** 不压缩的 8 位灰度 TIFF，一条消息一页。Tesseract 自己会一页一页读 */
export function toTiff(pages: readonly Pick<GrayPage, 'width' | 'height' | 'data'>[]): Uint8Array {
  const TAGS = 11;
  const ifdSize = 2 + TAGS * 12 + 4;
  const even = (size: number) => size + (size & 1);
  const total = pages.reduce((sum, page) => sum + ifdSize + 8 + even(page.data.length), 8);
  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x49492a00);
  view.setUint32(4, 8, true);
  let at = 8;
  pages.forEach((page, index) => {
    const resolution = at + ifdSize;
    const strip = resolution + 8;
    const next = strip + even(page.data.length);
    const SHORT = 3;
    const LONG = 4;
    const RATIONAL = 5;
    const tags: [tag: number, type: number, value: number][] = [
      [256, LONG, page.width],
      [257, LONG, page.height],
      [258, SHORT, 8],
      [259, SHORT, 1],
      [262, SHORT, 1],
      [273, LONG, strip],
      [277, SHORT, 1],
      [278, LONG, page.height],
      [279, LONG, page.data.length],
      [282, RATIONAL, resolution],
      [283, RATIONAL, resolution],
    ];
    view.setUint16(at, TAGS, true);
    tags.forEach(([tag, type, value], i) => {
      const entry = at + 2 + i * 12;
      view.setUint16(entry, tag, true);
      view.setUint16(entry + 2, type, true);
      view.setUint32(entry + 4, 1, true);
      if (type === SHORT) view.setUint16(entry + 8, value, true);
      else view.setUint32(entry + 8, value, true);
    });
    view.setUint32(at + 2 + TAGS * 12, index === pages.length - 1 ? 0 : next, true);
    view.setUint32(resolution, 300, true);
    view.setUint32(resolution + 4, 1, true);
    bytes.set(page.data, strip);
    at = next;
  });
  return bytes;
}
