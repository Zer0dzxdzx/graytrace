import type { CaseMessage, CaseView } from '../../../case/types';
import { mergeRanges, type Range } from '../../../utils/marks';
import { tidy } from '../../../utils/tidy';

/** 后端把这几种说法都写成「外部平台」，见 backend/agents/classify_extract.py 的 PLATFORM_RE */
const OTHER_PLATFORM = '外部平台';
const PLATFORM_WORDS = /外部平台|换个平台聊?|换平台|换地方说|转别处聊/g;

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 依次试的几种找法，前一种找到了就不再往下试。 */
function patternsFor(value: string): RegExp[] {
  if (value === OTHER_PLATFORM) return [PLATFORM_WORDS];
  // 只剩星号的，不能是 wx_****、https://****、****kfmt 里面的那一段
  const isBlank = /^\*+$/.test(value);
  const before = isBlank ? '(?<![\\w*/-])' : /^\w/.test(value) ? '(?<!\\w)' : '';
  const after = /[\w*]$/.test(value) ? '(?![\\w*])' : '';
  const exact = escaped(value);
  // 「80000元」认出来以后写成「80000 元」
  const loose = [...value.replace(/\s/g, '')].map(escaped).join('\\s*');
  // 同一个号换了写法：认出来的是「微信 ****fqhb」，原话里写的是 wx_****fqhb
  const code = /\*{4}([a-z]+)$/.exec(value)?.[1];
  const patterns = [
    `${before}${exact}${after}`,
    `${before}${loose}${after}`,
    ...(isBlank ? [] : [exact]),
    ...(code ? [`[\\w-]*\\*{4}${code}(?![\\w*])`] : []),
  ];
  return patterns.map((pattern) => new RegExp(pattern, 'g'));
}

function placesOf(text: string, value: string): Range[] {
  for (const pattern of patternsFor(value)) {
    const found = [...text.matchAll(pattern)].map(({ index, 0: words }) => ({
      start: index,
      end: index + words.length,
    }));
    if (found.length > 0) return found;
  }
  return [];
}

/** 结论引用的那几句。整条都引用的不算，全标上等于没标。 */
function quotedPlaces(text: string, { n, findings }: CaseMessage, { snapshot }: CaseView): Range[] {
  const { id, rawIntelId } = snapshot.cleanIntels[n - 1];
  const cited = new Set(findings.flatMap(({ evidenceIds }) => evidenceIds));
  return snapshot.evidenceItems
    .filter((item) => cited.has(item.id) && [id, rawIntelId].includes(item.sourceIntelId))
    .map(({ quoteMasked }) => tidy(quoteMasked))
    .filter((quote) => quote.length < text.length)
    .flatMap((quote) => placesOf(text, quote));
}

/**
 * 原话里哪几处是依据：认出来的账号、群、黑话，和判定用到的那几个字，同一个词出现几次就标几处。
 * 一个都没有时标结论引用的那句。
 */
export function marksOf(text: string, message: CaseMessage, view: CaseView): Range[] {
  const mine = new Set(message.entityIds);
  const values = new Set([
    ...view.entities.filter(({ id }) => mine.has(id)).map(({ valueMasked }) => valueMasked),
    ...message.findings.flatMap(({ quotesMasked = [] }) => quotesMasked.map(tidy)),
  ]);
  const ranges = [...values].flatMap((value) => placesOf(text, value));
  return mergeRanges(ranges.length > 0 ? ranges : quotedPlaces(text, message, view));
}
