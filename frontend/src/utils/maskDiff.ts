export interface TextPiece {
  text: string;
  changed: boolean;
}

export interface MaskedPair {
  /** 原文，changed = 被删掉的部分 */
  raw: TextPiece[];
  /** 脱敏后，changed = 打码后的内容 */
  clean: TextPiece[];
}

type Range = [start: number, end: number];

/** 逐字对比的计算量上限，超过就整段标记，避免超长文本卡住页面。 */
const MAX_CELLS = 1_500_000;
const TOKEN_CHAR = /[\x21-\x7e]/;

function changedRanges(raw: string, clean: string): { raw: Range[]; clean: Range[] } {
  let head = 0;
  while (head < raw.length && head < clean.length && raw[head] === clean[head]) head++;
  let tail = 0;
  while (tail < raw.length - head && tail < clean.length - head && raw[raw.length - 1 - tail] === clean[clean.length - 1 - tail]) tail++;

  const a = raw.slice(head, raw.length - tail);
  const b = clean.slice(head, clean.length - tail);
  if (!a && !b) return { raw: [], clean: [] };
  if (!a || !b || a.length * b.length > MAX_CELLS) {
    return { raw: [[head, head + a.length]], clean: [[head, head + b.length]] };
  }

  const width = b.length + 1;
  const dp = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      dp[i * width + j] = a[i] === b[j]
        ? dp[(i + 1) * width + j + 1] + 1
        : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1]);
    }
  }

  const rawRanges: Range[] = [];
  const cleanRanges: Range[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    const startI = i;
    const startJ = j;
    while ((i < a.length || j < b.length) && !(i < a.length && j < b.length && a[i] === b[j])) {
      if (j >= b.length || (i < a.length && dp[(i + 1) * width + j] >= dp[i * width + j + 1])) i++;
      else j++;
    }
    rawRanges.push([head + startI, head + i]);
    cleanRanges.push([head + startJ, head + j]);
  }
  return { raw: rawRanges, clean: cleanRanges };
}

/** 把改动范围扩到整个号码或网址，并合并相邻的范围。 */
function growToTokens(text: string, ranges: Range[]): Range[] {
  const grown: Range[] = [];
  for (const [from, to] of ranges) {
    let start = from;
    let end = to;
    while (start > 0 && TOKEN_CHAR.test(text[start - 1])) start--;
    while (end < text.length && TOKEN_CHAR.test(text[end])) end++;
    if (start === end) continue;
    const last = grown[grown.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else grown.push([start, end]);
  }
  return grown;
}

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

export function diffPair(raw: string, clean: string): MaskedPair {
  const ranges = changedRanges(raw, clean);
  return { raw: toPieces(raw, ranges.raw), clean: toPieces(clean, growToTokens(clean, ranges.clean)) };
}

/** 打码只把一段原文换成 ****，其余原样保留。所以脱敏后的开头、结尾要和原文一样，中间每一段都能按顺序找到。 */
function comesFrom(clean: string, raw: string): boolean {
  const text = raw.trim();
  const parts = clean.trim().split(/\*+/);
  const last = parts.pop()!;
  if (parts.length === 0) return text === last;
  let at = 0;
  return text.startsWith(parts[0]) && parts.every((part) => {
    const found = text.indexOf(part, at);
    at = found + part.length;
    return found >= 0;
  }) && text.endsWith(last) && text.length - last.length >= at;
}

/**
 * 前端手里的原文没有后端编号，只能按顺序配对，返回每条原文对应第几条清洗结果。
 * 去重会让清洗结果比原文少，所以遇到对不上的原文，就当作被去掉的那条（null），继续往后找。
 */
export function alignTexts(rawTexts: string[], cleanTexts: string[]): Array<number | null> {
  let c = 0;
  return rawTexts.map((raw, r) => {
    const canSkip = rawTexts.length - r > cleanTexts.length - c;
    return c >= cleanTexts.length || (canSkip && !comesFrom(cleanTexts[c], raw)) ? null : c++;
  });
}

/** 时间戳可能是秒或毫秒，分界和后端（pydantic）一样。 */
function toIso(time: string): string {
  const stamp = /^\d+(\.\d+)?$/.test(time) ? Number(time) * (Number(time) > 2e10 ? 1 : 1000) : Date.parse(time);
  return Number.isNaN(stamp) ? '' : new Date(stamp).toISOString();
}

/** 每条材料是什么时候发的，和清洗结果一一对应。只要有一条对不上就都不用，免得张冠李戴。 */
export function messageTimes(input: Array<{ content: string; createdAt: string }>, cleanTexts: string[]): string[] | undefined {
  const times: string[] = [];
  alignTexts(input.map((item) => item.content), cleanTexts).forEach((c, r) => {
    if (c !== null && comesFrom(cleanTexts[c], input[r].content)) times[c] = toIso(input[r].createdAt);
  });
  return times.length > 0 && cleanTexts.every((_, i) => times[i]) ? times : undefined;
}
