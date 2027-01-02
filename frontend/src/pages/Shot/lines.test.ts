import { describe, expect, it } from 'vitest';
import type { OcrTextPart } from '../../api/ocr';
import type { Screenshot } from '../../utils/screenshot';
import {
  canSplit,
  doubtOf,
  dropName,
  editText,
  isOpen,
  joinLines,
  keptOf,
  linesOf,
  originOf,
  repeatedName,
  settle,
  splitLine,
  textOf,
  type Line,
} from './lines';

/** 「今天〔晚|晓〕上」：〔〕里是拿不准的字，竖线后面是另一种读法 */
function partsOf(written: string): OcrTextPart[] {
  return written
    .split(/(〔[^〕]*〕)/)
    .filter(Boolean)
    .map((piece) => {
      const [, text, other] = /^〔([^|]*)\|?(.*)〕$/.exec(piece) ?? [];
      return text === undefined
        ? { kind: 'text', text: piece, other: null }
        : { kind: 'doubt', text, other: other || null };
    });
}

function shotOf(kind: Screenshot['kind'], ...written: string[]): Screenshot {
  return {
    kind,
    width: 100,
    height: 900,
    covers: [],
    warnings: [],
    messages: written.map((text, i) => ({
      n: i + 1,
      side: 'left',
      box: { x: 10, y: i * 100, width: 50, height: 20 },
      text,
      parts: partsOf(text),
      incomplete: false,
    })),
  };
}

const bubbles = (...written: string[]) =>
  linesOf(shotOf('bubbles', ...written), { shot: 1, firstId: 1 });
const textsOf = (lines: readonly Line[]) => keptOf(lines).map(textOf);
const doubtsOf = ({ parts }: Line) =>
  parts.filter(({ kind }) => kind === 'doubt').map(({ text }) => text);

describe('linesOf', () => {
  it('makes one line of each bubble, in the order of the picture', () => {
    const lines = bubbles('第一条', ' 第二条\n');
    expect(textsOf(lines)).toEqual(['第一条', '第二条']);
    expect(lines.map(({ id, from, box }) => [id, from, box?.y])).toEqual([
      [1, [1], 0],
      [2, [2], 100],
    ]);
  });

  it('cuts a picture without bubbles into its rows, and points nowhere', () => {
    const lines = linesOf(shotOf('whole', '群公告\n\n今〔晚〕开奖\n联系我'), {
      shot: 1,
      firstId: 1,
    });
    expect(textsOf(lines)).toEqual(['群公告', '今晚开奖', '联系我']);
    expect(doubtsOf(lines[1])).toEqual(['晚']);
    expect(lines.every(({ box }) => box === null)).toBe(true);
  });

  it('puts rows that are only a time aside, but never everything', () => {
    for (const time of [
      '20:15',
      '昨天 晚上 8:01',
      '5月21日 09:10',
      '星期三 20:15',
      '2026年5月21日 09:10',
    ]) {
      expect(textsOf(bubbles(time, '在吗'))).toEqual(['在吗']);
    }
    expect(textsOf(bubbles('晚上 8:01 开始', '20:15 见'))).toHaveLength(2);
    expect(textsOf(bubbles('20:15'))).toEqual(['20:15']);
  });
});

describe('改字', () => {
  const [line] = bubbles('今天〔晚〕上八点〔开〕奖');

  it('keeps the doubts that were not touched', () => {
    expect(doubtsOf(editText(line, '今天晚上九点开奖'))).toEqual(['晚', '开']);
    expect(doubtsOf(editText(line, '今天早上八点开奖'))).toEqual(['开']);
    expect(doubtsOf(editText(line, '请看：今天晚上八点开奖'))).toEqual(['晚', '开']);
  });

  it('always ends up with exactly what was typed', () => {
    for (const text of ['', '奖', '今今天晚上八点开奖', '完全不一样', '今天晚上八点开奖奖'])
      expect(textOf(editText(line, text))).toBe(text);
  });

  it('is settled word by word, and checked once nothing is left to doubt', () => {
    const once = settle(line, '晚');
    expect([doubtOf(once)?.text, isOpen(once)]).toEqual(['开', true]);
    const twice = settle(once, '并');
    expect([textOf(twice), isOpen(twice), twice.isChecked]).toEqual([
      '今天晚上八点并奖',
      false,
      true,
    ]);
  });

  it('can settle on nothing being there, and still asks for words that were never read', () => {
    const [extra] = bubbles('〔和〕凭口令进群');
    expect(textOf(settle(extra, ''))).toBe('凭口令进群');
    expect(isOpen(settle({ ...extra, isIncomplete: true }, ''))).toBe(true);
  });
});

describe('拆开和接起来', () => {
  const lines = bubbles('第一句第二〔句|勾〕', '第三句');

  it('splits at the cursor, both halves pointing at the same bubble', () => {
    const split = splitLine(lines, lines[0], 3);
    expect(textsOf(split)).toEqual(['第一句', '第二句', '第三句']);
    expect(split[0].box).toBe(split[1].box);
    expect(new Set(split.map(({ id }) => id)).size).toBe(3);
    expect(split.map(({ from }) => from)).toEqual([[1], [1], [2]]);
    expect(doubtOf(split[1])?.other).toBe('勾');
    expect(textsOf(joinLines(split, split[0], split[1]))).toEqual(['第一句第二句', '第三句']);
  });

  it('is not marked as checked by joining alone', () => {
    const [first, second] = bubbles('好的', '知道了');
    expect(joinLines([first, second], first, second)[0].isChecked).toBe(false);
    expect(joinLines([first, second], first, { ...second, isChecked: true })[0].isChecked).toBe(
      true,
    );
  });

  it('only splits where both sides have text', () => {
    expect([0, 3, 6].map((at) => canSplit(lines[0], at))).toEqual([false, true, false]);
  });

  it('joins two bubbles into one that covers both, and says where it came from', () => {
    const [joined] = joinLines(lines, lines[0], lines[1]);
    expect(joined).toMatchObject({ from: [1, 2], box: { x: 10, y: 0, width: 50, height: 120 } });
    expect([isOpen(joined), joined.isChecked]).toEqual([true, false]);
    expect(originOf(joined, 1)).toBe('截图第 1、2 条');
    expect(originOf({ ...joined, shot: 2 }, 3)).toBe('第 2 张截图第 1、2 条');
  });
});

describe('昵称', () => {
  it('finds a name that starts several messages, and takes it off', () => {
    const lines = bubbles('学姐\n三科打包 99 元', '保过吗？', '学姐\n不过全额退');
    expect(repeatedName(lines)).toEqual({ name: '学姐', count: 2 });
    expect(textsOf(dropName(lines, '学姐'))).toEqual(['三科打包 99 元', '保过吗？', '不过全额退']);
  });

  it('drops rows that are only the name when the picture has no bubbles', () => {
    const lines = linesOf(shotOf('whole', '团长\n草莓到了\n团长\n七点前来取'), {
      shot: 1,
      firstId: 1,
    });
    expect(textsOf(dropName(lines, repeatedName(lines)!.name))).toEqual(['草莓到了', '七点前来取']);
  });

  it('does not take a repeated message, a sentence, or the only text for a name', () => {
    expect(repeatedName(bubbles('好的', '好的'))).toBeNull();
    expect(repeatedName(bubbles('先付款，再发货\n一', '先付款，再发货\n二'))).toBeNull();
    expect(
      repeatedName(linesOf(shotOf('whole', '团长\n团长'), { shot: 1, firstId: 1 })),
    ).toBeNull();
  });
});
