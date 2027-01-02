import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OcrMessage, OcrMessagesResult } from '../api/ocr';
import type { GrayPage, Pixels } from './chatBubbles';
import { canStack, loadPicture, paintCovers, planUploads, readScreenshot } from './screenshot';

/** 灰底上竖着排几个白气泡，里面各有一道黑 */
function chat(count: number): Pixels {
  const width = 390;
  const height = 60 + count * 60;
  const data = new Uint8ClampedArray(width * height * 4).fill(237);
  const rect = (x: number, y: number, w: number, h: number, value: number) => {
    for (let row = y; row < y + h; row++)
      data.fill(value, (row * width + x) * 4, (row * width + x + w) * 4);
  };
  for (let i = 0; i < count; i++) {
    rect(62, 40 + i * 60, 200, 40, 255);
    rect(74, 52 + i * 60, 120, 16, 20);
  }
  return { width, height, data };
}

const message = (index: number, over: Partial<OcrMessage> = {}): OcrMessage => ({
  index,
  text: `第 ${index} 句`,
  parts: [{ kind: 'text', text: `第 ${index} 句`, other: null }],
  hide: [],
  read: [{ page: index + 1, x: 0, y: 0, width: 9999, height: 9999 }],
  ...over,
});
const answer = (messages: OcrMessage[], warnings: string[] = []): OcrMessagesResult => ({
  messages,
  ocrMode: 'chi_sim-psm6+11',
  warnings,
});

describe('readScreenshot', () => {
  it('一次传完，按图上的顺序编号，位置换回原图', async () => {
    const upload = vi.fn(async () => answer([message(0), message(1)]));
    const result = await readScreenshot(chat(2), upload);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(result.messages.map(({ n, text, side }) => [n, text, side])).toEqual([
      [1, '第 0 句', 'left'],
      [2, '第 1 句', 'left'],
    ]);
    expect(Math.abs(result.messages[1].box.y - 100)).toBeLessThan(4);
  });

  it('两种字号里遮住的号码都换算到原图同一个地方', async () => {
    const pages: number[] = [];
    const upload = async (tiff: Uint8Array) => {
      const view = new DataView(tiff.buffer);
      for (let at = view.getUint32(4, true); at !== 0; at = view.getUint32(at + 2 + 11 * 12, true))
        pages.push(view.getUint32(at + 2 + 8, true));
      const inner = (page: number) => ({
        page,
        x: 16,
        y: 16,
        width: pages[page - 1] - 32,
        height: 10,
      });
      return answer([message(0, { hide: [inner(1), inner(2)] })]);
    };
    const { covers, messages } = await readScreenshot(chat(1), upload);
    expect(covers).toHaveLength(2);
    for (const cover of covers) {
      expect(cover.x).toBeCloseTo(messages[0].box.x, 0);
      expect(Math.abs(cover.width - messages[0].box.width)).toBeLessThan(2);
    }
  });

  it('黑块不伸到气泡外面', async () => {
    const hide = [{ page: 1, x: 0, y: 0, width: 9999, height: 9999 }];
    const { covers, messages } = await readScreenshot(chat(1), async () =>
      answer([message(0, { hide })]),
    );
    expect(covers).toEqual([messages[0].box]);
  });

  it('有字没认出来就提醒，认全了不提醒', async () => {
    const half = [{ page: 2, x: 0, y: 0, width: 60, height: 9999 }];
    const result = await readScreenshot(chat(3), async () =>
      answer([
        message(0),
        message(1, { read: half }),
        message(2, { read: [], text: '', parts: [] }),
      ]),
    );
    expect(result.messages.map((item) => item.incomplete)).toEqual([false, true, true]);
  });

  it('同样的提醒只说一遍，出错原样抛出去', async () => {
    const result = await readScreenshot(chat(1), async () =>
      answer([message(0)], ['中文包不可用', '中文包不可用']),
    );
    expect(result.warnings).toEqual(['中文包不可用']);
    await expect(
      readScreenshot(chat(1), async () => {
        throw new Error('识别超时');
      }),
    ).rejects.toThrow('识别超时');
  });
});

describe('planUploads', () => {
  const page = (size: number): GrayPage => ({
    width: size,
    height: 1,
    data: new Uint8Array(size),
    source: { x: 0, y: 0, width: 1, height: 1 },
    scale: 1,
  });

  it('放得下就一批，放不下按顺序分开，一条消息的两页不拆散', () => {
    const pages = [100, 100, 100, 200, 200, 200].map(page);
    expect(planUploads(pages, 10_000)).toEqual([[0, 1, 2]]);
    expect(planUploads(pages, 1500)).toEqual([[0, 1], [2]]);
  });

  it('单条就超过上限也要传，让服务器来说太大', () => {
    expect(planUploads([5000, 5000].map(page), 1000)).toEqual([[0]]);
  });
});

describe('paintCovers', () => {
  it('向外取整，边上不会漏出半个像素', () => {
    const fillRect = vi.fn();
    const canvas = { getContext: () => ({ fillRect }) } as unknown as HTMLCanvasElement;
    paintCovers(canvas, [{ x: 10.6, y: 20.2, width: 30.5, height: 9.1 }]);
    expect(fillRect).toHaveBeenCalledWith(10, 20, 32, 10);
  });
});

describe('loadPicture', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('不是图片，或者图坏了，就说打不开', async () => {
    vi.stubGlobal('createImageBitmap', async () => Promise.reject(new Error('InvalidStateError')));
    await expect(loadPicture(new Blob(['文字']))).rejects.toThrow(
      '这张图打不开，请另存为 PNG 或 JPG 再试',
    );
  });

  it('太大的图不往下读，占的内存也还回去', async () => {
    const close = vi.fn();
    vi.stubGlobal('createImageBitmap', async () => ({ width: 8000, height: 6000, close }));
    await expect(loadPicture(new Blob())).rejects.toThrow('这张图太大了，请裁小一点再试');
    expect(close).toHaveBeenCalledOnce();
  });
});

describe('canStack', () => {
  const picture = (width: number, height: number) => ({ width, height }) as HTMLCanvasElement;

  it('太高或者太大就不再往下接', () => {
    expect(canStack(picture(1080, 2000), picture(1080, 2000))).toBe(true);
    expect(canStack(picture(1080, 9000), picture(1080, 8000))).toBe(false);
    expect(canStack(picture(4000, 6000), picture(4000, 6000))).toBe(false);
  });
});
