import { act } from '@testing-library/react';
import { vi } from 'vitest';

/*
 * 只给测试用：jsdom 没有动画，装上假的，记下放过什么，由测试决定什么时候放完。
 */

export class FakeAnimation {
  playState: AnimationPlayState = 'running';
  progress = 0;
  onfinish: (() => void) | null = null;
  readonly effect = { getComputedTiming: () => ({ progress: this.progress }) };
  readonly finished: Promise<void>;
  private settle!: { resolve: () => void; reject: (reason: Error) => void };

  constructor(
    readonly element: Element,
    readonly frames: Keyframe[] & PropertyIndexedKeyframes,
    readonly timing: KeyframeAnimationOptions = {},
  ) {
    this.finished = new Promise((resolve, reject) => {
      this.settle = { resolve, reject };
    });
    this.finished.catch(() => undefined);
  }

  /** 从点下去算起，什么时候放完 */
  get ends() {
    return Number(this.timing.delay ?? 0) + Number(this.timing.duration);
  }

  pause() {
    this.playState = 'paused';
  }

  cancel() {
    if (this.playState !== 'finished') this.settle.reject(new Error('AbortError'));
    this.playState = 'idle';
  }

  finish() {
    this.progress = 1;
    this.playState = 'finished';
    this.settle.resolve();
    this.onfinish?.();
  }
}

export function fakeMotion({ reduced = false } = {}) {
  const played: FakeAnimation[] = [];
  const running = () => played.filter((animation) => animation.playState === 'running');
  const install = (name: string, value: unknown) =>
    Object.defineProperty(Element.prototype, name, { configurable: true, writable: true, value });
  install(
    'animate',
    function (this: Element, frames: FakeAnimation['frames'], timing: KeyframeAnimationOptions) {
      const animation = new FakeAnimation(this, frames, timing);
      played.push(animation);
      return animation;
    },
  );
  install('getAnimations', function (this: Element) {
    return running().filter(({ element }) => element === this);
  });
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) =>
      ({
        matches: reduced && query.includes('reduce'),
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
      }) as unknown as MediaQueryList,
  );

  return {
    played,
    running,
    finish: () => act(() => running().forEach((animation) => animation.finish())),
    remove: () => {
      Reflect.deleteProperty(Element.prototype, 'animate');
      Reflect.deleteProperty(Element.prototype, 'getAnimations');
      vi.restoreAllMocks();
    },
  };
}
