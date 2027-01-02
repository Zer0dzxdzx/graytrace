import { describe, expect, it } from 'vitest';
import {
  findBubbles,
  missedInk,
  splitPicture,
  toPictureBox,
  toTiff,
  wholeCharacters,
  type Box,
  type Pixels,
} from './chatBubbles';

type Color = [number, number, number];
const WHITE: Color = [255, 255, 255];
const INK: Color = [25, 25, 25];

/** 手写一张图：先铺底色，再往上画块 */
class Canvas implements Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  constructor(width: number, height: number, background: Color) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4).fill(255);
    this.rect({ x: 0, y: 0, width, height }, background);
  }
  rect({ x, y, width, height }: Box, [r, g, b]: Color): this {
    for (let row = y; row < y + height; row++) {
      for (let column = x; column < x + width; column++) {
        const at = (row * this.width + column) * 4;
        this.data[at] = r;
        this.data[at + 1] = g;
        this.data[at + 2] = b;
      }
    }
    return this;
  }
  /** 一行假字：每个字是一个 size 高的方框，中间空心 */
  text(
    x: number,
    y: number,
    count: number,
    size: number,
    color: Color = INK,
    hole: Color = WHITE,
  ): this {
    for (let i = 0; i < count; i++) {
      const left = x + i * Math.round(size * 1.15);
      this.rect({ x: left, y, width: size, height: size }, color);
      this.rect({ x: left + 3, y: y + 3, width: size - 6, height: size - 6 }, hole);
    }
    return this;
  }
  bubble(box: Box, fill: Color, characters: number, size = 16, color: Color = INK): this {
    return this.rect(box, fill).text(box.x + 12, box.y + 12, characters, size, color, fill);
  }
}

const LEFT: Box = { x: 62, y: 80, width: 200, height: 40 };
const RIGHT: Box = { x: 190, y: 150, width: 138, height: 40 };
const near = (a: Box, b: Box, slack = 4) =>
  Math.abs(a.x - b.x) <= slack &&
  Math.abs(a.y - b.y) <= slack &&
  Math.abs(a.width - b.width) <= slack * 2 &&
  Math.abs(a.height - b.height) <= slack * 2;

describe('findBubbles', () => {
  it.each<[string, Color, Color, Color, Color]>([
    ['浅色', [237, 237, 237], WHITE, [149, 236, 105], INK],
    ['深色', [17, 17, 17], [44, 44, 44], [62, 181, 117], [220, 220, 220]],
    ['蓝底白字', [241, 242, 246], WHITE, [0, 153, 255], INK],
  ])('%s模式下左右两个气泡都找得到', (_name, background, left, right, ink) => {
    const picture = new Canvas(390, 300, background)
      .bubble(LEFT, left, 8, 16, ink)
      .bubble(RIGHT, right, 5, 16, right[2] === 255 && right[0] === 0 ? WHITE : ink);
    const found = findBubbles(picture);
    expect(found).toHaveLength(2);
    expect(near(found[0], LEFT) && near(found[1], RIGHT)).toBe(true);
    expect(found.map((bubble) => bubble.side)).toEqual(['left', 'right']);
  });

  it('全是对方发的长消息，两头都快顶到边，也不会认成自己发的', () => {
    const picture = new Canvas(390, 360, [237, 237, 237]);
    for (const y of [80, 160, 240]) {
      picture
        .rect({ x: 12, y, width: 40, height: 40 }, [111, 142, 168])
        .bubble({ x: 62, y, width: 286, height: 60 }, WHITE, 12);
    }
    expect(findBubbles(picture).map((bubble) => bubble.side)).toEqual(['left', 'left', 'left']);
  });

  it('没有头像时看跟谁对齐', () => {
    const picture = new Canvas(390, 360, [237, 237, 237])
      .bubble({ x: 10, y: 60, width: 340, height: 40 }, WHITE, 12)
      .bubble({ x: 10, y: 120, width: 150, height: 40 }, WHITE, 5)
      .bubble({ x: 40, y: 180, width: 340, height: 40 }, [149, 236, 105], 12)
      .bubble({ x: 230, y: 240, width: 150, height: 40 }, [149, 236, 105], 5);
    expect(findBubbles(picture).map((bubble) => bubble.side)).toEqual([
      'left',
      'left',
      'right',
      'right',
    ]);
  });

  it('方头像不算气泡，一个字的短气泡算', () => {
    const picture = new Canvas(390, 300, [237, 237, 237])
      .rect({ x: 12, y: 80, width: 40, height: 40 }, [172, 160, 82])
      .text(22, 90, 1, 18, WHITE, [172, 160, 82])
      .bubble({ x: 62, y: 80, width: 42, height: 42 }, WHITE, 1, 18);
    const found = findBubbles(picture);
    expect(found).toHaveLength(1);
    expect(found[0].x).toBeGreaterThan(55);
  });

  it('空的输入框和通栏的标题不算', () => {
    const picture = new Canvas(390, 300, [237, 237, 237])
      .rect({ x: 0, y: 0, width: 390, height: 44 }, WHITE)
      .text(140, 14, 5, 16)
      .rect({ x: 52, y: 250, width: 280, height: 36 }, WHITE);
    expect(findBubbles(picture)).toEqual([]);
  });

  it('渐变壁纸上的一大片颜色不算', () => {
    const picture = new Canvas(390, 400, WHITE);
    for (let y = 0; y < 400; y++) {
      for (let x = 0; x < 390; x++)
        picture.rect({ x, y, width: 1, height: 1 }, [120 + ((x + y) >> 3), 180, 150]);
    }
    picture.text(150, 30, 6, 12, INK, [150, 180, 150]).bubble(LEFT, WHITE, 8);
    const found = findBubbles(picture);
    expect(found).toHaveLength(1);
    expect(near(found[0], LEFT)).toBe(true);
  });

  it('压得很糊、颜色乱跳的绿气泡也找得到', () => {
    const picture = new Canvas(390, 300, [237, 237, 237]).bubble(RIGHT, [149, 236, 105], 5);
    let seed = 1;
    const noise = (range: number) => {
      seed = (seed * 16807) % 2147483647;
      return (seed % (range * 2 + 1)) - range;
    };
    for (let y = 0; y < 300; y += 4) {
      for (let x = 0; x < 390; x += 4) {
        const blue = noise(9);
        for (let i = 0; i < 16; i++)
          picture.data[((y + (i >> 2)) * 390 + x + (i & 3)) * 4 + 2] += blue;
      }
    }
    expect(findBubbles(picture)).toHaveLength(1);
  });

  it('气泡侧面的小尖角不会把框撑大', () => {
    const picture = new Canvas(390, 300, [237, 237, 237])
      .bubble(LEFT, WHITE, 8)
      .rect({ x: 55, y: 95, width: 7, height: 8 }, WHITE);
    expect(findBubbles(picture)[0].x).toBeGreaterThanOrEqual(58);
  });
});

describe('splitPicture', () => {
  const chat = () =>
    new Canvas(390, 300, [17, 17, 17])
      .bubble(LEFT, [44, 44, 44], 8, 16, [220, 220, 220])
      .bubble(RIGHT, [62, 181, 117], 5, 16, [6, 19, 11]);

  it('每条消息两页，先小字号后大字号，都是白底黑字', () => {
    const { kind, pages } = splitPicture(chat());
    expect(kind).toBe('bubbles');
    expect(pages).toHaveLength(4);
    expect(pages[0].source).toEqual(pages[2].source);
    expect(pages[2].scale / pages[0].scale).toBeCloseTo(34 / 28, 2);
    for (const page of pages) {
      const sorted = [...page.data].sort((a, b) => a - b);
      expect(sorted[sorted.length >> 1]).toBe(255);
      expect(sorted[0]).toBeLessThan(40);
    }
  });

  it('字号跟着图走，不看图有多宽', () => {
    const small = splitPicture(new Canvas(390, 200, [237, 237, 237]).bubble(LEFT, WHITE, 8, 14));
    const large = splitPicture(
      new Canvas(390, 200, [237, 237, 237]).bubble({ ...LEFT, height: 60 }, WHITE, 5, 28),
    );
    expect(small.pages[0].scale).toBeCloseTo(2, 1);
    expect(large.pages[0].scale).toBeCloseTo(1, 1);
  });

  it('圆角外面露出来的背景不会变成黑点', () => {
    const picture = chat().rect({ x: LEFT.x, y: LEFT.y, width: 4, height: 4 }, [17, 17, 17]);
    const [page] = splitPicture(picture).pages;
    const corner = Math.round(16 + 2 * page.scale);
    expect(page.data[corner * page.width + corner]).toBe(255);
  });

  it('每个气泡右下角都有小字时间时擦掉，只有一个有就留着', () => {
    const withTimes = (count: number) => {
      const picture = new Canvas(390, 320, [180, 210, 170]);
      [80, 150, 220].forEach((y, i) => {
        picture.bubble({ x: 62, y, width: 230, height: 46 }, WHITE, 6);
        if (i < count) picture.text(248, y + 28, 4, 8);
      });
      return splitPicture(picture)
        .pages.slice(0, 3)
        .map((page) => {
          let ink = 0;
          for (let y = 0; y < page.height; y++) {
            for (let x = Math.round(16 + 180 * page.scale); x < page.width; x++)
              if (page.data[y * page.width + x] < 128) ink++;
          }
          return ink > 0;
        });
    };
    expect(withTimes(3)).toEqual([false, false, false]);
    expect(withTimes(1)).toEqual([true, false, false]);
  });

  it('没有气泡的公告整张当一条', () => {
    const { kind, pages, bubbles } = splitPicture(
      new Canvas(400, 200, WHITE).text(20, 30, 12, 18).text(20, 70, 9, 18),
    );
    expect([kind, pages.length, bubbles.length]).toEqual(['whole', 2, 0]);
    expect(pages[0].source).toEqual({ x: 0, y: 0, width: 400, height: 200 });
  });
});

describe('位置换算和漏字提醒', () => {
  const page = splitPicture(new Canvas(390, 300, [237, 237, 237]).bubble(LEFT, WHITE, 8)).pages[1];

  it('小图上的框换回原图，差不到两个像素', () => {
    const first = {
      x: 16 + (LEFT.x + 12 - page.source.x) * page.scale,
      y: 16 + (LEFT.y + 12 - page.source.y) * page.scale,
      width: 16 * page.scale,
      height: 16 * page.scale,
    };
    const back = toPictureBox(first, page);
    expect(Math.abs(back.x - (LEFT.x + 12))).toBeLessThan(2);
    expect(back.width).toBeCloseTo(16, 5);
  });

  it('认全了是 0，后半句没认出来就是一大截', () => {
    const all = { x: 0, y: 0, width: page.width, height: page.height };
    expect(missedInk(page, [all])).toBe(0);
    expect(missedInk(page, [{ ...all, width: page.width * 0.4 }])).toBeGreaterThan(0.3);
    expect(missedInk(page, [])).toBe(1);
  });
});

describe('wholeCharacters', () => {
  // 三个 6 宽的字，中间隔 4
  const width = 40;
  const data = new Uint8Array(width * 20).fill(255);
  for (const left of [5, 15, 25])
    for (let y = 5; y < 15; y++) data.fill(0, y * width + left, y * width + left + 6);
  const page = { width, height: 20, data };

  it('框切在字中间时，放到整个字都盖住，不吞掉旁边的字', () => {
    expect(wholeCharacters({ x: 18, y: 4, width: 4, height: 12 }, page)).toEqual({
      x: 14,
      y: 4,
      width: 8,
      height: 12,
    });
  });

  it('本来就没切到字，不动', () => {
    const box = { x: 13, y: 4, width: 10, height: 12 };
    expect(wholeCharacters(box, page)).toEqual(box);
  });
});

describe('toTiff', () => {
  it('写出来的每一页都能按 TIFF 的规矩读回去', () => {
    const pages = [
      { width: 3, height: 2, data: Uint8Array.of(0, 50, 100, 150, 200, 250) },
      { width: 1, height: 3, data: Uint8Array.of(9, 8, 7) },
    ];
    const bytes = toTiff(pages);
    const view = new DataView(bytes.buffer);
    expect([...bytes.slice(0, 4)]).toEqual([0x49, 0x49, 0x2a, 0]);
    const read = [];
    for (let at = view.getUint32(4, true); at !== 0; ) {
      const count = view.getUint16(at, true);
      const tags = new Map<number, number>();
      for (let i = 0; i < count; i++) {
        const entry = at + 2 + i * 12;
        const short = view.getUint16(entry + 2, true) === 3;
        tags.set(
          view.getUint16(entry, true),
          short ? view.getUint16(entry + 8, true) : view.getUint32(entry + 8, true),
        );
      }
      expect([...tags.keys()]).toEqual([...tags.keys()].sort((a, b) => a - b));
      const strip = tags.get(273)!;
      read.push({
        width: tags.get(256),
        height: tags.get(257),
        data: bytes.slice(strip, strip + tags.get(279)!),
      });
      at = view.getUint32(at + 2 + count * 12, true);
    }
    expect(read).toEqual(pages);
  });
});
