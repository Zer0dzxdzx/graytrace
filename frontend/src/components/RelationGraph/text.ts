/** 名称的字号，图里的长度都按没缩放时算 */
export const NAME_SIZE = 16;

const WIDE = /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u3000-\u303F]/;
/** 占几分之几个字宽，在浏览器里量过正文的字体。前面的先算 */
const SHARES: Array<[RegExp, number]> = [
  [/…/, 1.1],
  [WIDE, 1],
  [/m/, 0.95],
  [/[A-Zw%@]/, 0.82],
  [/[02-9]/, 0.65],
  [/[ftr]/, 0.43],
  [/[ijl1I.,:;'|! ]/, 0.38],
  [/[-_*()[\]/\\]/, 0.54],
];
const USUAL_SHARE = 0.61;

/** 估算一行字有多宽。SVG 里的字不会自动换行，画之前就要知道放不放得下。宁可估宽一点。 */
export function textWidth(text: string, size: number): number {
  const shares = [...text].map(
    (char) => SHARES.find(([pattern]) => pattern.test(char))?.[1] ?? USUAL_SHARE,
  );
  return size * shares.reduce((sum, share) => sum + share, 0);
}

/** 截短时末尾留几个字：名字相近的账号，差别多半在最后几位 */
const TAIL = 4;

/** 放不下就从中间截短，开头和最后几位都留着。 */
export function fitText(text: string, size: number, room: number): string {
  if (textWidth(text, size) <= room) return text;
  const chars = [...text];
  const tail = chars.slice(-TAIL).join('');
  const head = chars.slice(0, -TAIL);
  while (head.length > 1 && textWidth(`${head.join('')}…${tail}`, size) > room) head.pop();
  return `${head.join('').trimEnd()}…${tail}`;
}

/** 名字最多写到这么宽，十四个字符的账号放得下。再宽就会碰到中心旁边往外拐的线 */
export const NAME_MAX = 140;
/** 「高危」红牌的宽，和它右边的空 */
export const HIGH_TAG = { width: 36, gap: 6 };

/** 一个账号、群或链接的字占多宽：名字，和下面那行小字。红牌以后可能会有，先留着地方。 */
export function entityWidth({ name, beside }: { name: string; beside: string }): number {
  const small = HIGH_TAG.width + (beside ? HIGH_TAG.gap : 0) + textWidth(beside, NAME_SIZE);
  return Math.max(small, Math.min(NAME_MAX, textWidth(name, NAME_SIZE)));
}
