import type { BatchItem } from '../../case/useCreateCase';
import DEMO_INTEL from '../../constants/demoIntel';
import { visibleText } from '../../utils/visible';

/** 内置样例。每次都是同一个，靠它认出「失败的是样例那一批」 */
export const SAMPLE_BATCH = { items: DEMO_INTEL };

/** 和后端的上限一样，见 backend/api/analyze.py 和 contracts/models.py */
const MAX_ITEMS = 200;
const MAX_CHARS = 5000;
const MAX_ORIGIN = 120;
/** 问题多的时候先说前几条，改完再看后面的 */
const MAX_PROBLEMS = 4;

const SOURCE_TYPES: Array<BatchItem['sourceType']> = [
  'simulated',
  'public_sample',
  'authorized',
  'desensitized',
  'demo_fixed',
];

export interface ParsedText {
  items: BatchItem[];
  isJson: boolean;
  /** 看着像 JSON 却读不出来，只好按普通文字分 */
  isBrokenJson: boolean;
  /** 从聊天软件里复制出来的，有名字和时间的那几行不算材料 */
  isChatLog: boolean;
}

/** 空白、控制符、单独出现的附加符号、盲文空格，都不算看得见的字 */
const SEEN = /[^\p{Zs}\p{Zl}\p{Zp}\p{Cc}\p{Cf}\p{Mn}\p{Me}\u2800]/u;

/** 人能不能看见字。和后端跳过哪些用同一个标准，见 compliance_clean.py 的 has_visible_text */
export const hasVisibleText = (text: string) => SEEN.test(visibleText(text));

/** 「点这里领取」下面可以藏着网址，导出时另记在 href 里，补在字后面。和后端的 telegram_export.py 一样 */
function withAddress(shown: string, href: unknown): string {
  const hidden = typeof href === 'string' && /^https?:\/\//.test(href) && !shown.includes(href);
  return hidden ? `${shown}（${href}）` : shown;
}

/** 带链接、@账号 的消息，导出时会拆成几段：["加我 ", {"type": "mention", "text": "@abc"}]，接起来才是原话 */
function joined(value: unknown): string {
  if (Array.isArray(value)) return value.map(joined).join('');
  if (value !== null && typeof value === 'object') {
    const { text, href } = value as Record<string, unknown>;
    return withAddress(joined(text), href);
  }
  return String(value ?? '');
}

/** 图片、零宽字这些看不见字的，当作空的。截断时剩下的半个表情换成 �：服务器不收半个字 */
function wordsOf(value: unknown): string {
  const words = joined(value)
    .replace(/\p{Surrogate}/gu, '\ufffd')
    .trim();
  return hasVisibleText(words) ? words : '';
}

/** 只留用得上的几项，别的不带走。没写时间、出处就空着 */
function itemOf(value: unknown): BatchItem {
  const { content, text, sourceType, createdAt, origin } = (
    value !== null && typeof value === 'object' ? value : { content: value }
  ) as Record<string, unknown>;
  const from = wordsOf(origin);
  return {
    content: wordsOf(content) || wordsOf(text),
    sourceType: (sourceType ?? 'simulated') as BatchItem['sourceType'],
    ...(createdAt ? { createdAt: String(createdAt) } : {}),
    ...(from ? { origin: from } : {}),
  };
}

/** 一条、一组，或者聊天软件导出的 {"messages": [...]} */
function listOf(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value !== null && typeof value === 'object' && 'messages' in value)
    return listOf(value.messages);
  return [value];
}

/** 读不出来返回 null。允许多写一个逗号 */
function parseJson(text: string): BatchItem[] | null {
  for (const version of [text, text.replace(/,\s*([}\]])/g, '$1')]) {
    try {
      return listOf(JSON.parse(version)).map(itemOf);
    } catch {
      // 换去掉多余逗号的再试
    }
  }
  return null;
}

const DATE = /(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/;
/** 名字再长，这一行就多半是一句话了 */
const MAX_NAME = 24;

/** 「张三 2026/5/21 17:10:05」这样一行里的时间，名字在前在后都行。别的是 null */
function sentAt(line: string): string | null {
  const found = DATE.exec(line);
  if (!found) return null;
  const name = line.replace(found[0], '').trim();
  if (name.length > MAX_NAME || /[，。！？；、]/.test(name)) return null;
  const [year, month, day, hour, minute, second] = found.slice(1).map((part) => Number(part ?? 0));
  return new Date(year, month - 1, day, hour, minute, second).toISOString();
}

/** 从聊天软件里复制出来的：一行名字和时间，下面几行是他发的一条。第一行不是这样就不算。 */
function parseChatLog(lines: string[]): BatchItem[] | null {
  const items: BatchItem[] = [];
  for (const line of lines) {
    const createdAt = sentAt(line);
    if (createdAt) items.push({ content: '', sourceType: 'simulated', createdAt });
    else if (items.length === 0) return null;
    else items[items.length - 1].content += `\n${line}`;
  }
  const said = items
    .map((item) => ({ ...item, content: item.content.trim() }))
    .filter(({ content }) => content);
  return said.length > 0 ? said : null;
}

/** 一行一条，空行跳过；整段是 JSON 或聊天记录，就按它们的样子分。 */
export function parseText(text: string): ParsedText {
  // 「[图片]」「[微笑]」开头的是聊天记录，不是 JSON
  const looksLikeJson = /^\s*(\{|\[\s*[{"\]])/.test(text);
  const fromJson = looksLikeJson ? parseJson(text) : null;
  if (fromJson) return { items: fromJson, isJson: true, isBrokenJson: false, isChatLog: false };
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(hasVisibleText);
  const fromChat = parseChatLog(lines);
  return {
    items: fromChat ?? lines.map((content) => ({ content, sourceType: 'simulated' })),
    isJson: false,
    isBrokenJson: looksLikeJson,
    isChatLog: fromChat !== null,
  };
}

function isTime(text: string): boolean {
  const isTimestamp = /^\d+(\.\d+)?$/.test(text);
  return isTimestamp || (/^\d{4}-\d{2}-\d{2}/.test(text) && !Number.isNaN(Date.parse(text)));
}

/** 后端会为了这几种情况把整批退回来，先说清楚是哪一条。 */
function problemOf({ content, sourceType, createdAt, origin = '' }: BatchItem): string | null {
  const { length } = Array.from(content);
  if (length > MAX_CHARS) return `有 ${length} 个字，一条最多 ${MAX_CHARS} 个字`;
  if (!SOURCE_TYPES.includes(sourceType))
    return `sourceType 写的是「${sourceType}」，只能是 ${SOURCE_TYPES.join('、')}`;
  if (createdAt && !isTime(createdAt))
    return `createdAt 写的是「${createdAt}」，要写成 2026-05-21T09:00:00Z 这样`;
  if (origin.length > MAX_ORIGIN) return `origin（出处）太长，最多 ${MAX_ORIGIN} 个字`;
  return null;
}

/** 图片、投票、名片和空的那几条不拦着别的：照样送去，分析时跳过，后面的编号才对得上。没有就是 null */
export function blankNote(items: readonly BatchItem[]): string | null {
  // 贴的文字里空行早就跳过了，这里只会是 JSON
  const blank = items.filter(({ content }) => !content).length;
  return blank > 0 && blank < items.length ? `有 ${blank} 条没读到字，分析时会跳过。` : null;
}

/** 不能开始的原因，一行一句。没问题是空的。 */
export function problemsOf(items: readonly BatchItem[]): string[] {
  if (items.length > 0 && items.every(({ content }) => !content))
    return ['没有读到字，要写成 [{"content": "原话"}] 这样。'];
  if (items.length > MAX_ITEMS)
    return [`一次最多 ${MAX_ITEMS} 条，现在有 ${items.length} 条，分几次放进来。`];
  const all = items.flatMap((item, i) => {
    const problem = problemOf(item);
    return problem ? [`第 ${i + 1} 条：${problem}`] : [];
  });
  const more = all.length - MAX_PROBLEMS;
  return more > 0 ? [...all.slice(0, MAX_PROBLEMS), `还有 ${more} 条也有问题`] : all;
}
