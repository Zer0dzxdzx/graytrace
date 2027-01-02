import { useState } from 'react';

/* 两条缓动，和 styles/motion.css 里的同名变量一样，什么时候用哪条写在那边。改的时候两处一起改。 */
export const ARRIVE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
export const BRAKE = 'cubic-bezier(0.333, 0.667, 0.667, 1)';

/** 系统设置了「减少动态效果」。 */
const wantsLess = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** 能不能放位置和形状的动画。要求减少，或者环境放不了（测试、很旧的浏览器）时，直接是最后的样子。 */
export const canMove = () =>
  typeof Element.prototype.animate === 'function' &&
  typeof Element.prototype.getAnimations === 'function' &&
  typeof Promise.allSettled === 'function' &&
  !wantsLess();

/** 滚到某处时，是滑过去还是直接到。 */
export const scrollPace = (): ScrollBehavior => (wantsLess() ? 'auto' : 'smooth');

/**
 * 放一段动画，默认起步快、收尾慢。放完就回到样式表里的样子；要停在最后一帧等着收尾的，自己写 fill。
 * 放不了时返回 null。
 */
export function play(
  element: Element,
  frames: PropertyIndexedKeyframes,
  duration: number,
  more?: KeyframeAnimationOptions,
): Animation | null {
  return canMove() ? element.animate(frames, { duration, easing: ARRIVE, ...more }) : null;
}

/** 打印时正在放的动画直接到最后一帧。样式表里的动画不用管，motion.css 的打印规则会去掉。 */
export function finishBeforePrint() {
  window.addEventListener('beforeprint', () => {
    document.getAnimations?.().forEach((animation) => {
      if (animation.constructor === Animation) animation.finish();
    });
  });
}

export type Cue = 'ready' | 'run' | 'over';

interface Watching {
  /** 露出几成才开始。比屏幕还高的按一屏算 */
  part?: number;
  /** 那几成要升到屏幕多高的地方，1 是下沿 */
  line?: number;
}

/**
 * 看着几块内容滚进屏幕，一开始就先报一次各在哪里。
 * ready：刚露出边，先摆成开头的样子；run：大半进了屏幕，开始；over：不在屏幕里，直接画完。
 * 没进过屏幕的内容一直是画完的样子，所以整页截图和打印不会缺线。
 * 用滚动事件而不用 IntersectionObserver：滚动事件在这一帧画出来之前就到，跳到某一节时不会先闪一下画完的样子。
 */
export function watchScenes(
  elements: Element[],
  cue: (el: Element, cue: Cue) => void,
  { part = 0.6, line = 0.84 }: Watching = {},
): () => void {
  const now = new Map<Element, Cue>();
  const timers = new Map<Element, number>();
  const disarm = (el: Element) => {
    window.clearTimeout(timers.get(el));
    timers.delete(el);
  };
  const tell = (el: Element, next: Cue) => {
    if (next !== 'ready') disarm(el);
    if (now.get(el) === next) return;
    now.set(el, next);
    cue(el, next);
  };
  const look = () => {
    const screen = window.innerHeight;
    const boxes = elements.map((el) => el.getBoundingClientRect());
    elements.forEach((el, i) => {
      const { top, bottom, height } = boxes[i];
      const most = Math.min(height, screen) * part;
      if (top >= screen || bottom <= 0) return tell(el, 'over');
      if (now.get(el) === 'run') return;
      if (bottom < most || top + most > screen) {
        disarm(el);
        tell(el, 'ready');
      } else if (top + most <= screen * line) tell(el, 'run');
      else {
        tell(el, 'ready');
        // 已经看得见大半，只是停在屏幕下沿不再滚动，也不能一直缺着
        if (!timers.has(el))
          timers.set(
            el,
            window.setTimeout(() => tell(el, 'run'), 1000),
          );
      }
    });
  };
  look();
  window.addEventListener('scroll', look, { passive: true });
  window.addEventListener('resize', look);
  return () => {
    window.removeEventListener('scroll', look);
    window.removeEventListener('resize', look);
    elements.forEach(disarm);
  };
}

/** 打开页面以后，这个值有没有变过。刚打开时就有的内容直接显示，变化以后才放动画。 */
export function useChanged(value: unknown): boolean {
  const [first] = useState(value);
  const [changed, setChanged] = useState(false);
  if (!changed && value !== first) setChanged(true);
  return changed;
}
