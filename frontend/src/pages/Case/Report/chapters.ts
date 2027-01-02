import type { CaseMessage, CaseView } from '../../../case/types';
import { VERDICT_WORDS, waitingWord } from '../../../case/words';
import {
  isCountOnly,
  reportChapters,
  sourceNumber,
  type ReportChapter,
} from '../../../utils/report';

/** 写同一条材料的章节。规则和旧报告一条材料一章，大模型可能给一条材料写好几章。 */
export interface OwnChapters {
  /** 说明就是从这一章来的，锚点也用它 */
  main?: ReportChapter;
  more: ReportChapter[];
}

/** 报告里的一个位置 */
export interface Place {
  anchor: string;
  /** 「材料 3」「总述」 */
  name: string;
}

/** 说整份报告的质检问题，显示在标题下面 */
export const TOP: Place = { anchor: 'report-top', name: '开头' };

export interface ChapterMap {
  own: (n: number) => OwnChapters;
  anchorOf: (n: number) => string;
  /** 整批的总述。引用的材料都确认过才算，不然会把没确认的写进报告 */
  overviews: ReportChapter[];
  /** 由章节编号找到它在报告里的位置。没写进报告的返回 undefined */
  placeOf: (sectionId: string) => Place | undefined;
  /** 这一章写的是哪几条材料，章节不存在就是空的 */
  numbersOf: (sectionId: string) => number[];
}

/** 一章写的是哪几条材料。 */
function numbersIn({ snapshot }: CaseView, { number, section }: ReportChapter): number[] {
  if (number) return [number];
  const cited = new Set(section.evidenceIds ?? []);
  const numbers = snapshot.evidenceItems
    .filter(({ id }) => cited.has(id))
    .map(({ sourceIntelId }) => sourceNumber(snapshot, sourceIntelId));
  return [...new Set(numbers)].filter(Boolean);
}

/** 把分析时写的章节，和现在报告里要写的材料对上。章节编号是分析时定的，存下来的链接一直能用。 */
export function mapChapters(view: CaseView, confirmed: CaseMessage[]): ChapterMap {
  const chapters = reportChapters(view.snapshot, view.snapshot.report?.sections ?? []);
  const numbers = new Map(chapters.map((chapter) => [chapter.id, numbersIn(view, chapter)]));
  const isInReport = (n: number) => confirmed.some((message) => message.n === n);

  const own = new Map(
    confirmed.map(({ n }): [number, OwnChapters] => {
      const mine = chapters.filter(({ id }) => numbers.get(id)!.join() === String(n));
      const told = mine.filter(({ section }) => !isCountOnly(section.body));
      // 挑的办法和 case/why.ts 一样：编好号的那章优先
      const main = told.find(({ number }) => number) ?? told[0] ?? mine[0];
      return [n, { main, more: told.filter((chapter) => chapter !== main) }];
    }),
  );
  const overviews = chapters.filter(
    ({ id, section }) =>
      numbers.get(id)!.length > 1 &&
      numbers.get(id)!.every(isInReport) &&
      !isCountOnly(section.body),
  );
  const anchorOf = (n: number) => own.get(n)?.main?.id ?? `message-${n}`;
  const numbersOf = (sectionId: string) => numbers.get(sectionId) ?? [];

  return {
    own: (n) => own.get(n)!,
    anchorOf,
    overviews,
    numbersOf,
    placeOf: (sectionId) => {
      if (overviews.some(({ id }) => id === sectionId)) return { anchor: sectionId, name: '总述' };
      const [n, ...others] = numbersOf(sectionId);
      return others.length === 0 && isInReport(n)
        ? { anchor: anchorOf(n), name: `材料 ${n}` }
        : undefined;
    },
  };
}

/** 地址里 # 后面那段指的是哪里：滚到 anchor，或者用 note 说明为什么报告里没有。 */
export function findPlace(
  view: CaseView,
  { anchorOf, numbersOf, placeOf }: ChapterMap,
  hash: string,
): { anchor?: string; note?: string } {
  const id = hash.slice(1);
  const entity = id.startsWith('entity-')
    ? view.entities.find((item) => item.id === id.slice('entity-'.length))
    : undefined;
  const numbers = entity?.messages ?? numbersOf(id);
  const place = entity
    ? numbers
        .map(anchorOf)
        .map(placeOf)
        .find((found) => found !== undefined)
    : placeOf(id);
  if (place) return { anchor: place.anchor };
  // 没有章节的材料，和说整份报告的质检问题，用的是页面自己的锚点
  if (id.startsWith('message-') || id === TOP.anchor) return { anchor: id };
  if (numbers.length === 0) return {};
  if (numbers.length > 1) return { note: '要找的这一章提到了没确认的材料，没写进报告。' };
  const message = view.messages[numbers[0] - 1];
  const { n, verdict } = message;
  return {
    note: `材料 ${n} 没写进报告：${verdict ? VERDICT_WORDS[verdict].log : waitingWord(message)}。`,
  };
}
