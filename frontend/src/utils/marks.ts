/** 一段文字里的一截，从 start 到 end（不含 end） */
export interface Range {
  start: number;
  end: number;
}

export interface TextPiece {
  text: string;
  marked: boolean;
}

/** 从前往后排，重叠的合成一段。 */
export function mergeRanges(ranges: Range[]): Range[] {
  const merged: Range[] = [];
  for (const { start, end } of [...ranges].sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (last && start < last.end) last.end = Math.max(last.end, end);
    else merged.push({ start, end });
  }
  return merged;
}

/** 这几个词都在哪里，同一个词出现几次就找几处。找不到的忽略。 */
export function findWords(text: string, words: string[]): Range[] {
  const ranges: Range[] = [];
  for (const word of new Set(words.filter(Boolean))) {
    for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length))
      ranges.push({ start: at, end: at + word.length });
  }
  return mergeRanges(ranges);
}

/** 切成标记和不标记的几段。 */
export function markText(text: string, words: string[]): TextPiece[] {
  const pieces: TextPiece[] = [];
  let at = 0;
  for (const { start, end } of findWords(text, words)) {
    if (start > at) pieces.push({ text: text.slice(at, start), marked: false });
    pieces.push({ text: text.slice(start, end), marked: true });
    at = end;
  }
  if (at < text.length) pieces.push({ text: text.slice(at), marked: false });
  return pieces;
}
