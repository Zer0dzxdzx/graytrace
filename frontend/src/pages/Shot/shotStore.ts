import { create } from 'zustand';
import type { OcrMessagesResult } from '../../api/ocr';
import { ApiError } from '../../api/request';
import type { Batch } from '../../case/useCreateCase';
import { messageOf } from '../../utils/errors';
import {
  canStack,
  loadPicture,
  paintCovers,
  pixelsOf,
  readScreenshot,
  stackPictures,
  urlOf,
  type Screenshot,
} from '../../utils/screenshot';
import { isOpen, keptOf, linesOf, originOf, textOf, type Line } from './lines';

/** 现在能看到的图：认完以前是原图，认完以后号码已经涂黑 */
interface Picture {
  url: string;
  width: number;
  height: number;
}

interface ShotState {
  picture: Picture | null;
  lines: Line[];
  pickedId: number;
  /** 已经认完几张 */
  shotCount: number;
  isSample: boolean;
  /** 有的图没找到气泡，是整张送去认的 */
  hasWhole: boolean;
  warnings: string[];
  /** 正在认，从什么时候开始的 */
  since: number | null;
  /** isMissing：服务器上没装识别程序，重试也没用 */
  failed: { problem: string; isMissing: boolean } | null;
  /** 刚做完的一步。一开始改字，就不能再撤销了 */
  done: { text: string; before: Pick<ShotState, 'lines' | 'pickedId'> } | null;
}

const EMPTY: ShotState = {
  picture: null,
  lines: [],
  pickedId: 0,
  shotCount: 0,
  isSample: false,
  hasWhole: false,
  warnings: [],
  since: null,
  failed: null,
  done: null,
};

/** 正在核对的截图。只在内存里，刷新就没了。 */
export const useShot = create<ShotState>(() => EMPTY);
const { getState: get, setState: set } = useShot;

/** 正在看的那条。它被去掉了，就看第一条 */
export function pickedOf({
  lines,
  pickedId,
}: Pick<ShotState, 'lines' | 'pickedId'>): Line | undefined {
  const kept = keptOf(lines);
  return kept.find(({ id }) => id === pickedId) ?? kept[0];
}

/** 要认的一张图。recorded 是样例图提前认好的结果 */
interface Job {
  canvas: HTMLCanvasElement;
  recorded?: OcrMessagesResult;
}

/** 正在认的，或者刚没认成的那张 */
let job: Job | null = null;
/** 已经认完、涂黑的图，几张接成一张 */
let board: HTMLCanvasElement | null = null;

const SERVER_HAS_NO_OCR = 503;
/** 切大图会让页面卡住一下，先让新页面画出来 */
const letPagePaint = () => new Promise((resolve) => setTimeout(resolve, 30));

/** 认完的这张接在下面，新认出来的文字排在后面。 */
async function addResult(now: Job, found: Screenshot) {
  const { canvas, recorded } = now;
  paintCovers(canvas, found.covers);
  const { canvas: next, y } = board ? stackPictures(board, canvas) : { canvas, y: 0 };
  const url = await urlOf(next);
  // 等的时候又换了一张图，这张的结果就不要了
  if (job !== now) return URL.revokeObjectURL(url);
  const { picture, lines, shotCount, isSample, hasWhole, warnings } = get();
  const fresh = linesOf(found, {
    shot: shotCount + 1,
    firstId: Math.max(0, ...lines.map(({ id }) => id)) + 1,
  }).map((line) => ({ ...line, box: line.box && { ...line.box, y: line.box.y + y } }));
  const kept = keptOf(fresh);
  if (picture) URL.revokeObjectURL(picture.url);
  board = next;
  job = null;
  set({
    picture: { url, width: next.width, height: next.height },
    lines: [...lines, ...fresh],
    pickedId: (kept.find(isOpen) ?? kept[0])?.id ?? get().pickedId,
    shotCount: shotCount + 1,
    isSample: isSample || recorded !== undefined,
    hasWhole: hasWhole || found.kind === 'whole',
    warnings: [...new Set([...warnings, ...found.warnings])],
    since: null,
    done: null,
  });
}

async function read(now: Job) {
  job = now;
  set({ since: Date.now(), failed: null });
  try {
    await letPagePaint();
    const { canvas, recorded } = now;
    const found = await readScreenshot(pixelsOf(canvas), recorded && (async () => recorded));
    if (job === now) await addResult(now, found);
  } catch (error) {
    if (job !== now) return;
    const isMissing = error instanceof ApiError && error.status === SERVER_HAS_NO_OCR;
    set({ since: null, failed: { problem: messageOf(error, '请稍后再试'), isMissing } });
  }
}

/** 收起这张截图。已经放进案件的图还要用，不能删 */
export function closeShot({ keepPicture = false } = {}) {
  const { picture } = get();
  if (picture && !keepPicture) URL.revokeObjectURL(picture.url);
  job = null;
  board = null;
  set(EMPTY);
}

function openJob(file: Blob, first: Job) {
  closeShot();
  const { width, height } = first.canvas;
  set({ picture: { url: URL.createObjectURL(file), width, height } });
  void read(first);
}

/** 打开一张图，接着就去认字。图打不开会抛错，message 给人看。 */
export async function openPicture(file: Blob): Promise<void> {
  openJob(file, { canvas: await loadPicture(file) });
}

/** 样例图：字是用同一个识别程序提前认好的，没装识别程序也能看。见 scripts/sample-shot.mjs */
export async function openSample(): Promise<void> {
  const [picture, result] = await Promise.all([
    fetch('/sample/chat.png'),
    fetch('/sample/chat.json'),
  ]);
  if (!picture.ok || !result.ok) throw new Error('样例图没有下载下来，请再试一次');
  const file = await picture.blob();
  const recorded: OcrMessagesResult = await result.json();
  openJob(file, { canvas: await loadPicture(file), recorded });
}

/** 再加一张，接在后面。前面核对过的都还在。 */
export async function addPicture(file: Blob): Promise<void> {
  if (get().since !== null) throw new Error('上一张还没认完，等一下再加');
  const canvas = await loadPicture(file);
  if (board && !canStack(board, canvas)) throw new Error('放不下了，先分析前面这几张');
  void read({ canvas });
}

export function readAgain() {
  if (job && get().since === null) void read(job);
}

/** 后来加的那张不认了 */
export function giveUpReading() {
  job = null;
  set({ failed: null });
}

/** 留下的文字和涂黑的截图，拿去分析 */
export function batchOf({ lines, picture, shotCount }: ShotState): Batch {
  return {
    items: keptOf(lines).map((line) => ({
      content: textOf(line).trim(),
      sourceType: 'desensitized',
      origin: originOf(line, shotCount),
      box: line.box,
    })),
    picture: picture ?? undefined,
  };
}
