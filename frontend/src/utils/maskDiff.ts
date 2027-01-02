export interface TextPiece {
  text: string;
  changed: boolean;
}

type Range = [start: number, end: number];

function toPieces(text: string, ranges: Range[]): TextPiece[] {
  const pieces: TextPiece[] = [];
  let at = 0;
  for (const [start, end] of ranges) {
    if (start > at) pieces.push({ text: text.slice(at, start), changed: false });
    if (end > start) pieces.push({ text: text.slice(start, end), changed: true });
    at = Math.max(at, end);
  }
  if (at < text.length) pieces.push({ text: text.slice(at), changed: false });
  return pieces;
}

/** **** 和后面的代号，见 backend/core/pseudonym.py。代号后面紧跟字母数字时，后端会多加一个空格 */
const MASK = /\*{4,}(?:[bcdfghjkmnpqrstvwxz]{4}(?![A-Za-z0-9_*])(?: (?=[A-Za-z0-9_*]))?)?|\*+/;

/** 打码只把一段原文换成 ****，其余原样保留。所以脱敏后的开头、结尾要和原文一样，中间每一段都能按顺序找到。 */
function comesFrom(clean: string, raw: string): boolean {
  const text = raw.trim();
  const parts = clean.trim().split(MASK);
  const last = parts.pop()!;
  if (parts.length === 0) return text === last;
  let at = 0;
  return (
    text.startsWith(parts[0]) &&
    parts.every((part) => {
      const found = text.indexOf(part, at);
      at = found + part.length;
      return found >= 0;
    }) &&
    text.endsWith(last) &&
    text.length - last.length >= at
  );
}

/** 打码前的原话，changed = 后来被遮掉的那几段。送来时就打过码的星号不算。和打码后的对不上时，原样返回，不乱标。 */
export function hiddenParts(raw: string, clean: string): TextPiece[] {
  if (!comesFrom(clean, raw)) return [{ text: raw, changed: false }];
  const [first, ...rest] = clean.trim().split(MASK);
  const ranges: Range[] = [];
  let at = raw.length - raw.trimStart().length + first.length;
  rest.forEach((part, i) => {
    const end = i === rest.length - 1 ? raw.trimEnd().length - part.length : raw.indexOf(part, at);
    const [before, hidden] = /^(\**)(.*?)\**$/s.exec(raw.slice(at, end))!.slice(1);
    if (hidden) ranges.push([at + before.length, at + before.length + hidden.length]);
    at = end + part.length;
  });
  return toPieces(raw, ranges);
}
