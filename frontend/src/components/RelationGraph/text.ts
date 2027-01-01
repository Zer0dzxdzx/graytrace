const WIDE = /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u3000-\u303F]/;
const SLIM = /[ijlftrI.,:;'|! ]/;

/** 估算一行字有多宽。SVG 里的字不会自动换行，画之前就要知道放不放得下。宁可估宽一点。 */
export function textWidth(text: string, size: number): number {
  let width = 0;
  for (const char of text) {
    if (char === '…') width += 1.1;
    else if (WIDE.test(char)) width += 1;
    else if (SLIM.test(char)) width += 0.36;
    else if (/[-_*()[\]/\\]/.test(char)) width += 0.5;
    else width += /[A-Zmw%@]/.test(char) ? 0.82 : 0.59;
  }
  return width * size;
}

/** 放不下就从末尾截短，加上省略号。 */
export function fitText(text: string, size: number, room: number): string {
  if (textWidth(text, size) <= room) return text;
  const chars = [...text];
  while (chars.length > 1 && textWidth(`${chars.join('')}…`, size) > room) chars.pop();
  return `${chars.join('').trimEnd()}…`;
}

/** 名称最多写到这么宽。再宽就会碰到中心旁边往外拐的线 */
const NAME_MAX = 140;
const NAME_GAP = 12;

/**
 * 同一排的名称各能写多宽。旁边的名称短，就把空出来的地方让给长的；
 * 两边都长，就各占一格，谁也不越过中线。都不会比 cell 窄。
 */
export function nameRooms(names: Array<{ key: string; x: number; y: number; width: number }>, cell: number, mapWidth: number): Map<string, number> {
  return new Map(names.map((name) => {
    const halves = names
      .filter((other) => other.key !== name.key && other.y === name.y)
      .map((other) => Math.abs(other.x - name.x) - NAME_GAP - (other.width <= cell ? other.width / 2 : Infinity));
    const half = Math.min(NAME_MAX / 2, name.x, mapWidth - name.x, ...halves);
    return [name.key, Math.max(cell, 2 * half)];
  }));
}
