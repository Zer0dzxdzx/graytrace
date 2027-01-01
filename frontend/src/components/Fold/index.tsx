import { useEffect, useLayoutEffect, useRef, useState, type HTMLAttributes } from 'react';
import { flushSync } from 'react-dom';
import { play, SHIFT } from '../Marks/motion';

const OPEN_MS = 220;
const CLOSE_MS = 180;
/** 放完停住，等一起收尾 */
const HOLD = { easing: SHIFT, fill: 'both' } as const;

/** 页面里从面板往外数的每一层，到正文区或抽屉为止 */
function layersOf(panel: HTMLElement): HTMLElement[] {
  const layers: HTMLElement[] = [];
  for (let at: HTMLElement | null = panel; at && !at.matches('.app-main, .ant-drawer-body'); at = at.parentElement) layers.push(at);
  return layers;
}

/** 排在面板后面、可能被它推下去的内容 */
function contentAfter(layers: HTMLElement[]): HTMLElement[] {
  const after: HTMLElement[] = [];
  for (const layer of layers) {
    for (let next = layer.nextElementSibling; next; next = next.nextElementSibling) after.push(next as HTMLElement);
  }
  // fixed 的面板放进带 transform 的盒子里会跑位，所以装着它的不动
  return after.filter((item) => !Array.from(item.children).some((child) => getComputedStyle(child).position === 'fixed'));
}

/** 这一块背后是什么颜色 */
function paperUnder(item: HTMLElement): string {
  for (let at: HTMLElement | null = item; at; at = at.parentElement) {
    const { backgroundColor } = getComputedStyle(at);
    if (backgroundColor !== 'rgba(0, 0, 0, 0)') return backgroundColor;
  }
  return '#fff';
}

/** 面板占着位置和不占位置时，后面每一块各差多少 */
function shiftsBy(panel: HTMLElement, after: HTMLElement[]): number[] {
  const { scrollX, scrollY } = window;
  const tops = () => after.map((item) => item.getBoundingClientRect().top + window.scrollY);
  const pushed = tops();
  // 先让它脱离排版再量。宽度不变，里面就不用重新排，比 display: none 快得多
  Object.assign(panel.style, { width: `${panel.offsetWidth}px`, position: 'absolute' });
  const natural = tops();
  Object.assign(panel.style, { width: '', position: '' });
  // 页面变短的一瞬间，浏览器可能把滚动位置往上收
  if (window.scrollY !== scrollY) window.scrollTo(scrollX, scrollY);
  return pushed.map((top, i) => top - natural[i]);
}

interface Slide {
  animations: Animation[];
  /** 从露出几成到露出几成，1 是全部 */
  shares: [number, number];
  height: number;
  after: HTMLElement[];
  shifts: number[];
}

/**
 * 面板从露出 pixels 那么多，变成全露或全收，后面的内容跟着让开。
 * 只动 clip-path 和 transform，中途不重新排版。放不了动画时返回 null。
 * before 是还没放完就被打断的上一段，位移照它的推算，不用再量一遍。
 */
function slide(panel: HTMLElement, open: boolean, pixels: number, before: Slide | null): Slide | null {
  const duration = open ? OPEN_MS : CLOSE_MS;
  const { height } = panel.getBoundingClientRect();
  // 很高的面板最多有一屏在画面里，只按这一截来动，不然一眨眼就到底了
  const seen = Math.min(height, window.innerHeight);
  const shares: Slide['shares'] = [Math.min(pixels, seen) / Math.max(1, height), open ? seen / Math.max(1, height) : 0];
  const first = play(panel, { clipPath: shares.map((share) => `inset(0 0 ${100 - share * 100}% 0)`) }, duration, HOLD);
  if (!first) return null;

  const layers = layersOf(panel);
  const after = before?.after ?? contentAfter(layers);
  const shifts = before?.shifts.map((shift) => shift && shift + height - before.height) ?? shiftsBy(panel, after);
  const moves = after.flatMap((item, i) => {
    const { top, bottom } = item.getBoundingClientRect();
    // 画面外的不用动
    if (Math.abs(shifts[i]) < 1 || top - shifts[i] > window.innerHeight || bottom < 0) return [];
    const paper = paperUnder(item);
    return [
      // 相加：同一次点击可能收起一块、展开另一块，两段位移要一起算
      play(item, { transform: shares.map((share) => `translateY(${shifts[i] * (share - 1)}px)`) }, duration, { ...HOLD, composite: 'add' }),
      // 垫上底色：移动得快时裁切和位移可能差一帧，没有底色两边的字会叠在一起。
      // 底色单独放一段，不和位移绑在一起
      play(item, { backgroundColor: [paper, paper] }, duration, HOLD),
    ];
  });
  // 外层的底边已经在展开后的位置上，后面的内容会从它上面经过，先藏起来
  const edges = layers.slice(1).map((layer) => (
    getComputedStyle(layer).borderBottomWidth === '0px' ? null : play(layer, { borderBottomColor: ['transparent', 'transparent'] }, duration, HOLD)
  ));
  return { animations: [first, ...[...moves, ...edges].filter((move) => move !== null)], shares, height, after, shifts };
}

/** 现在露出了多少像素 */
function revealed({ animations, shares: [from, to], height }: Slide): number {
  return (from + (to - from) * (animations[0].effect?.getComputedTiming().progress ?? 1)) * height;
}

function stop(slide: Slide | null) {
  slide?.animations.forEach((animation) => animation.cancel());
}

interface FoldProps extends HTMLAttributes<HTMLDivElement> {
  open: boolean;
}

/** 可以展开和收起的一块内容。收起的动画放完以前，内容还留在页面上；中途再点就从半路往回走。 */
function Fold({ open, children, ...box }: FoldProps) {
  const panel = useRef<HTMLDivElement>(null);
  const sliding = useRef<Slide | null>(null);
  const wasOpen = useRef(open);
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  // 收起时外面往往已经不给内容了，继续用最后一次的
  const content = useRef(children);
  if (open) content.current = children;

  // 开关变了要动；展开途中内容才到（先是「正在加载」），也要按新的高度接着展开
  useLayoutEffect(() => {
    const now = sliding.current;
    const grown = now !== null && open && now.height !== panel.current!.getBoundingClientRect().height;
    if (wasOpen.current === open && !grown) return;
    wasOpen.current = open;

    const pixels = now ? revealed(now) : open ? 0 : Infinity;
    stop(now);
    const next = slide(panel.current!, open, pixels, now);
    sliding.current = next;
    if (!next) {
      setShown(open);
      return;
    }
    next.animations[0].onfinish = () => {
      if (!open) flushSync(() => setShown(false));
      stop(next);
      sliding.current = null;
    };
  }, [open, children]);

  useEffect(() => () => stop(sliding.current), []);

  return shown ? <div ref={panel} {...box}>{content.current}</div> : null;
}

export default Fold;
