import type { AnalysisRunResult } from '../../api/analyze';

export interface SourceQuote {
  key: string;
  /** 「材料 3」。编号 = 清洗后保留下来的第几条，每一页都一样 */
  label: string;
  text: string;
  /** 要在原文里标出来的片段 */
  marks: string[];
  /** 这条消息是什么时候发的，不知道就没有 */
  time?: string;
}

export interface TextPiece {
  text: string;
  marked: boolean;
}

/** 把原文切成标记和不标记的几段。重叠的片段合并成一段，原文里找不到的片段忽略。 */
export function markText(text: string, marks: string[]): TextPiece[] {
  const ranges: Array<[start: number, end: number]> = [];
  for (const mark of new Set(marks.filter(Boolean))) {
    for (let at = text.indexOf(mark); at >= 0; at = text.indexOf(mark, at + mark.length)) ranges.push([at, at + mark.length]);
  }
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);

  const pieces: TextPiece[] = [];
  let at = 0;
  for (let i = 0; i < ranges.length; i++) {
    const start = ranges[i][0];
    let end = ranges[i][1];
    while (i + 1 < ranges.length && ranges[i + 1][0] < end) end = Math.max(end, ranges[++i][1]);
    if (start > at) pieces.push({ text: text.slice(at, start), marked: false });
    pieces.push({ text: text.slice(start, end), marked: true });
    at = end;
  }
  if (at < text.length) pieces.push({ text: text.slice(at), marked: false });
  return pieces;
}

/** 每条材料是什么时候发的，和 cleanIntels 一一对应，由 usePick 从导入时的原文对上。 */
export interface WithTimes {
  messageTimes?: string[];
}

type Sources = Pick<AnalysisRunResult, 'cleanIntels' | 'evidenceItems' | 'entities'> & WithTimes;

/** 某条材料的编号，从 1 开始；找不到返回 0。 */
export function sourceNumber(result: Pick<Sources, 'cleanIntels'>, sourceIntelId: string): number {
  return result.cleanIntels.findIndex((item) => item.id === sourceIntelId || item.rawIntelId === sourceIntelId) + 1;
}

/**
 * 由证据编号找回原文，交给 SourceStrip 显示。结论、实体、关系都有 evidenceIds，直接传进来。
 *
 * phrases 是要标出来的字，选中实体时传它的值。不传时标出这些证据涉及的实体；
 * 一个实体都没有，就标证据摘录本身。
 */
export function quotesFor(result: Sources, evidenceIds: string[], phrases?: string[]): SourceQuote[] {
  const wanted = new Set(evidenceIds);
  const bySource = new Map<string, Sources['evidenceItems']>();
  for (const item of result.evidenceItems) {
    if (wanted.has(item.id)) bySource.set(item.sourceIntelId, [...(bySource.get(item.sourceIntelId) ?? []), item]);
  }

  return [...bySource]
    .map(([sourceId, evidence]) => {
      const number = sourceNumber(result, sourceId);
      const excerpts = evidence.map((item) => item.quoteMasked);
      // 找不到整条材料时退回到证据摘录
      const text = number ? result.cleanIntels[number - 1].cleanTextMasked : excerpts.join('\n');
      const ids = new Set(evidence.map((item) => item.id));
      const candidates = phrases
        ?? result.entities.filter((entity) => entity.evidenceIds.some((id) => ids.has(id))).map((entity) => entity.valueMasked);
      const found = candidates.filter((phrase) => phrase && text.includes(phrase));
      return {
        key: sourceId,
        number,
        label: number ? `材料 ${number}` : '证据摘录',
        text,
        marks: found.length > 0 ? found : excerpts,
        time: result.messageTimes?.[number - 1],
      };
    })
    .sort((a, b) => (a.number || Infinity) - (b.number || Infinity))
    .map(({ key, label, text, marks, time }) => ({ key, label, text, marks, time }));
}
