import {
  uploadOcrMessages,
  type OcrMessage,
  type OcrMessagesResult,
  type OcrTextPart,
} from '../api/ocr';
import {
  missedInk,
  splitPicture,
  toPictureBox,
  toTiff,
  wholeCharacters,
  type Box,
  type GrayPage,
  type Pixels,
  type SplitPicture,
} from './chatBubbles';

export interface ScreenshotMessage {
  /** 从 1 起，和图上的编号一致 */
  n: number;
  side: 'left' | 'right';
  /** 在原图上的位置 */
  box: Box;
  text: string;
  parts: OcrTextPart[];
  /** 图上有字没认出来，要人对着图补 */
  incomplete: boolean;
}

export interface Screenshot {
  /** whole = 没找到气泡，整张图当一条 */
  kind: SplitPicture['kind'];
  width: number;
  height: number;
  messages: ScreenshotMessage[];
  /** 原图上要涂黑的地方 */
  covers: Box[];
  warnings: string[];
}

/** 服务器最多收 5 MB，留一点余量给表单本身 */
const MAX_UPLOAD_BYTES = 4.5 * 1024 * 1024;
const MISSED_INK = 0.03;
/** 一张图最多这么多像素，再大浏览器处理起来会卡 */
const MAX_PICTURE_PIXELS = 40_000_000;

/** 按大小分几次传。一条消息的两种字号必须在同一次里 */
export function planUploads(pages: readonly GrayPage[], limit = MAX_UPLOAD_BYTES): number[][] {
  const count = pages.length / 2;
  const batches: number[][] = [];
  let size = Infinity;
  for (let i = 0; i < count; i++) {
    const bytes = pages[i].data.length + pages[i + count].data.length + 400;
    if (size + bytes > limit) {
      batches.push([]);
      size = 0;
    }
    batches[batches.length - 1].push(i);
    size += bytes;
  }
  return batches;
}

/** 黑块不伸到气泡外面去 */
function clip(box: Box, within: Box): Box {
  const x = Math.max(box.x, within.x);
  const y = Math.max(box.y, within.y);
  return {
    x,
    y,
    width: Math.min(box.x + box.width, within.x + within.width) - x,
    height: Math.min(box.y + box.height, within.y + within.height) - y,
  };
}

function place(split: SplitPicture, batch: readonly number[], result: OcrMessagesResult) {
  const count = split.pages.length / 2;
  const pageAt = (number: number) => {
    const at = number - 1;
    return split.pages[batch[at % batch.length] + (at < batch.length ? 0 : count)];
  };
  const covers: Box[] = [];
  const messages = result.messages.map((message: OcrMessage): ScreenshotMessage => {
    const index = batch[message.index];
    for (const box of message.hide) {
      const page = pageAt(box.page);
      covers.push(clip(toPictureBox(wholeCharacters(box, page), page), page.source));
    }
    const readPage = message.read.length > 0 ? pageAt(message.read[0].page) : split.pages[index];
    return {
      n: index + 1,
      side: split.bubbles[index]?.side ?? 'left',
      box: split.pages[index].source,
      text: message.text,
      parts: message.parts,
      // 整张图里有头像和图标，笔画对不上很正常，不提醒
      incomplete:
        split.kind === 'bubbles'
          ? missedInk(readPage, message.read) > MISSED_INK
          : message.text === '',
    };
  });
  return { messages, covers };
}

export async function readScreenshot(
  pixels: Pixels,
  upload: (tiff: Uint8Array) => Promise<OcrMessagesResult> = uploadOcrMessages,
): Promise<Screenshot> {
  const split = splitPicture(pixels);
  const count = split.pages.length / 2;
  const messages: ScreenshotMessage[] = [];
  const covers: Box[] = [];
  const warnings = new Set<string>();
  for (const batch of planUploads(split.pages)) {
    const pages = [
      ...batch.map((i) => split.pages[i]),
      ...batch.map((i) => split.pages[i + count]),
    ];
    // 服务器一次只认一张图，所以一批一批传
    const result = await upload(toTiff(pages));
    const placed = place(split, batch, result);
    messages.push(...placed.messages);
    covers.push(...placed.covers);
    result.warnings.forEach((warning) => warnings.add(warning));
  }
  return {
    kind: split.kind,
    width: pixels.width,
    height: pixels.height,
    messages,
    covers,
    warnings: [...warnings],
  };
}

/** 手机照片带旋转信息，先转正，框和字才对得上 */
export async function loadPicture(file: Blob): Promise<HTMLCanvasElement> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('这张图打不开，请另存为 PNG 或 JPG 再试');
  }
  if (bitmap.width * bitmap.height > MAX_PICTURE_PIXELS) {
    bitmap.close();
    throw new Error('这张图太大了，请裁小一点再试');
  }
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  // 透明底的图直接取像素会变黑
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}

export function pixelsOf(canvas: HTMLCanvasElement): Pixels {
  return canvas
    .getContext('2d', { willReadFrequently: true })!
    .getImageData(0, 0, canvas.width, canvas.height);
}

/** 直接改画布上的像素，不是在上面盖一层，所以保存下来的小图里也没有号码 */
export function paintCovers(canvas: HTMLCanvasElement, covers: readonly Box[]): void {
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#10151c';
  for (const box of covers) {
    const x = Math.floor(box.x);
    const y = Math.floor(box.y);
    context.fillRect(x, y, Math.ceil(box.x + box.width) - x, Math.ceil(box.y + box.height) - y);
  }
}

/** 画布转成能放进 <img> 的地址，只在本标签页有效 */
export async function urlOf(canvas: HTMLCanvasElement): Promise<string> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/webp', 0.92),
  );
  if (!blob) throw new Error('这张图太大了，请裁小一点再试');
  return URL.createObjectURL(blob);
}

/** 两张图之间空一条，看得出是两张 */
const GAP = 24;
/** 再高有的浏览器就画不出来了 */
const MAX_HEIGHT = 16_384;

/** 几张截图接成一长张。下面那张从 y 开始 */
export function stackPictures(
  top: HTMLCanvasElement,
  bottom: HTMLCanvasElement,
): { canvas: HTMLCanvasElement; y: number } {
  const canvas = document.createElement('canvas');
  const y = top.height + GAP;
  canvas.width = Math.max(top.width, bottom.width);
  canvas.height = y + bottom.height;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(top, 0, 0);
  context.drawImage(bottom, 0, y);
  return { canvas, y };
}

export function canStack(top: HTMLCanvasElement, bottom: HTMLCanvasElement): boolean {
  const height = top.height + GAP + bottom.height;
  return height <= MAX_HEIGHT && height * Math.max(top.width, bottom.width) <= MAX_PICTURE_PIXELS;
}
