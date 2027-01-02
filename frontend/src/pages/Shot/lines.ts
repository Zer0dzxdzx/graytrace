import type { OcrTextPart } from '../../api/ocr';
import type { Box } from '../../utils/chatBubbles';
import type { Screenshot } from '../../utils/screenshot';

/** 截图里的一条文字。合并、拆开以后，不再和图上的气泡一一对应。 */
export interface Line {
  id: number;
  /** 在第几张截图里，从 1 数 */
  shot: number;
  /** 是那张截图里从上往下第几条，合并过就有几个 */
  from: number[];
  /** 在图上的位置。整张图没找到气泡时没有 */
  box: Box | null;
  /** 头像在哪一边 */
  side: 'left' | 'right';
  parts: OcrTextPart[];
  /** 图上还有字没认出来 */
  isIncomplete: boolean;
  /** 人看过，没问题了 */
  isChecked: boolean;
  isDropped: boolean;
}

const plain = (text: string): OcrTextPart => ({ kind: 'text', text, other: null });
const sizeOf = (parts: readonly OcrTextPart[]) =>
  parts.reduce((total, { text }) => total + text.length, 0);

export const textOf = ({ parts }: Pick<Line, 'parts'>): string =>
  parts.map(({ text }) => text).join('');
export const isBlank = (line: Line) => textOf(line).trim() === '';
export const keptOf = (lines: readonly Line[]) => lines.filter(({ isDropped }) => !isDropped);
/** 第一个拿不准的字。没有就是 undefined */
export const doubtOf = ({ parts }: Line) => parts.find(({ kind }) => kind === 'doubt');
/** 还要人看一眼 */
export const isOpen = (line: Line) =>
  !line.isChecked && (line.isIncomplete || isBlank(line) || doubtOf(line) !== undefined);

/** 取出第 start 到 end 个字。拿不准的词切开后，每一半仍然拿不准，但另一种读法对不上了。 */
function slice(parts: readonly OcrTextPart[], start: number, end: number): OcrTextPart[] {
  const cut: OcrTextPart[] = [];
  let at = 0;
  for (const part of parts) {
    const text = part.text.slice(Math.max(start - at, 0), Math.max(end - at, 0));
    if (text !== '') cut.push(text === part.text ? part : { ...part, text, other: null });
    at += part.text.length;
  }
  return cut;
}

/** 去掉头尾的空格和换行 */
function trim(parts: readonly OcrTextPart[]): OcrTextPart[] {
  const text = textOf({ parts: [...parts] });
  return slice(parts, text.length - text.trimStart().length, text.trimEnd().length);
}

/** 整行就是一个时间：「昨天 20:15」「5月21日 晚上 8:01」 */
function isTime(text: string): boolean {
  return /^(\d{4}[年/-])?(\d{1,2}[月/-]\d{1,2}日?)?\s*(今天|昨天|前天|(星期|周)[一二三四五六日天])?\s*(凌晨|早上|上午|中午|下午|晚上)?\s*\d{1,2}[:：]\d{2}$/.test(
    text.trim(),
  );
}

/** 整张图认成一大段，按行分开，一行一条。 */
function rowsOf(parts: readonly OcrTextPart[]): OcrTextPart[][] {
  const rows: OcrTextPart[][] = [];
  let start = 0;
  for (const row of textOf({ parts: [...parts] }).split('\n')) {
    rows.push(trim(slice(parts, start, start + row.length)));
    start += row.length + 1;
  }
  return rows.filter((row) => row.length > 0);
}

/** 识别结果变成一条条文字。只写着时间的先放到「去掉的」里。 */
export function linesOf(
  { kind, messages }: Screenshot,
  { shot, firstId }: { shot: number; firstId: number },
): Line[] {
  const found =
    kind === 'bubbles'
      ? messages.map(({ box, side, parts, incomplete }) => ({
          box,
          side,
          parts: trim(parts),
          isIncomplete: incomplete,
        }))
      : messages
          .flatMap(({ parts }) => rowsOf(parts))
          .map((parts) => ({ box: null, side: 'left' as const, parts, isIncomplete: false }));
  const hasMore = found.some((line) => !isTime(textOf(line)));
  return found.map((line, i) => ({
    ...line,
    id: firstId + i,
    shot,
    from: [i + 1],
    isChecked: false,
    isDropped: hasMore && isTime(textOf(line)),
  }));
}

/** 改字。没动到的地方，拿不准的标记留着；动到了，就算人已经看过。 */
export function editText(line: Line, text: string): Line {
  const old = textOf(line);
  const longest = Math.min(old.length, text.length);
  let head = 0;
  while (head < longest && old[head] === text[head]) head++;
  let tail = 0;
  while (tail < longest - head && old[old.length - 1 - tail] === text[text.length - 1 - tail])
    tail++;
  const typed = text.slice(head, text.length - tail);
  return {
    ...line,
    parts: [
      ...slice(line.parts, 0, head),
      ...(typed ? [plain(typed)] : []),
      ...slice(line.parts, old.length - tail, old.length),
    ],
  };
}

/** 第一个拿不准的词，定下来是 text。都定了，这条就算核对好了。 */
export function settle(line: Line, text: string): Line {
  const at = line.parts.findIndex(({ kind }) => kind === 'doubt');
  const parts = line.parts.flatMap((part, i) => (i === at ? (text ? [plain(text)] : []) : [part]));
  const settled = { ...line, parts };
  return { ...settled, isChecked: !line.isIncomplete && doubtOf(settled) === undefined };
}

/** 从第 at 个字前面拆成两条，都指着图上同一个地方。 */
export function splitLine(lines: readonly Line[], line: Line, at: number): Line[] {
  const halves = [slice(line.parts, 0, at), slice(line.parts, at, sizeOf(line.parts))].map(trim);
  const nextId = Math.max(...lines.map(({ id }) => id)) + 1;
  return lines.flatMap((each) =>
    each === line
      ? [
          { ...line, parts: halves[0] },
          { ...line, parts: halves[1], id: nextId },
        ]
      : [each],
  );
}

/** 从第 at 个字前面拆开，两边是不是都有字 */
export function canSplit(line: Line, at: number): boolean {
  const text = textOf(line);
  return text.slice(0, at).trim() !== '' && text.slice(at).trim() !== '';
}

function around(a: Box, b: Box): Box {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

/** 接到前一条的后面 */
export function joinLines(lines: readonly Line[], before: Line, line: Line): Line[] {
  const joined: Line = {
    ...before,
    from: [...new Set([...before.from, ...line.from])],
    box:
      before.box && line.box && (before.box === line.box ? line.box : around(before.box, line.box)),
    parts: [...before.parts, ...line.parts],
    isIncomplete: before.isIncomplete || line.isIncomplete,
    isChecked: (before.isChecked || line.isChecked) && !isOpen(before) && !isOpen(line),
  };
  return lines.flatMap((each) => (each === before ? [joined] : each === line ? [] : [each]));
}

const firstRow = (line: Line) => textOf(line).split('\n')[0].trim();
/** 昵称不长，里面也没有句子的标点 */
const MAX_NAME = 12;
const couldBeName = (text: string) =>
  text.length > 0 && text.length <= MAX_NAME && !/[，。！？,!?…：:]/.test(text);

/** 有的聊天软件把昵称写在气泡里，每条开头都认出来一遍。出现两次以上的才问。 */
export function repeatedName(lines: readonly Line[]): { name: string; count: number } | null {
  const counts = new Map<string, number>();
  for (const line of keptOf(lines)) {
    const row = firstRow(line);
    // 整条就这几个字的，只有没气泡的图才可能是昵称；有气泡时多半真的说了两遍
    const canDrop = line.box === null || textOf(line).includes('\n');
    if (canDrop && couldBeName(row)) counts.set(row, (counts.get(row) ?? 0) + 1);
  }
  const [name, count] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
  return count > 1 && keptOf(dropName(lines, name)).length > 0 ? { name, count } : null;
}

/** 去掉每条开头的这个昵称；整条就是昵称的，不要这条。 */
export function dropName(lines: readonly Line[], name: string): Line[] {
  return lines.map((line) => {
    if (line.isDropped || firstRow(line) !== name) return line;
    const rest = trim(
      slice(line.parts, textOf(line).indexOf(name) + name.length, sizeOf(line.parts)),
    );
    return rest.length > 0 ? { ...line, parts: rest } : { ...line, isDropped: true };
  });
}

/** 写进案件的出处：「截图第 2 条」 */
export function originOf({ shot, from }: Line, shotCount: number): string {
  return `${shotCount > 1 ? `第 ${shot} 张` : ''}截图第 ${from.join('、')} 条`;
}
