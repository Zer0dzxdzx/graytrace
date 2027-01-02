import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAnimation, fakeMotion } from './fakeMotion';
import {
  ARRIVE,
  BRAKE,
  canMove,
  finishBeforePrint,
  play,
  scrollPace,
  watchScenes,
  type Cue,
} from './motion';

let motion: ReturnType<typeof fakeMotion> | undefined;
afterEach(() => {
  motion?.remove();
  motion = undefined;
});

const FRAMES = { opacity: [0, 1] };

describe('the shared motion rules', () => {
  it('uses the same easings in scripts and in the style sheet', () => {
    const css = readFileSync('src/styles/motion.css', 'utf8');
    for (const [name, easing] of Object.entries({ arrive: ARRIVE, brake: BRAKE })) {
      expect(css).toContain(`--${name}: ${easing};`);
    }
  });

  it('moves nothing where animation is missing or the reader asked for less of it', () => {
    expect(canMove()).toBe(false);
    expect(play(document.body, FRAMES, 200)).toBeNull();

    motion = fakeMotion({ reduced: true });
    expect(canMove()).toBe(false);
    expect(scrollPace()).toBe('auto');
    expect(play(document.body, FRAMES, 200)).toBeNull();
    expect(motion.played).toHaveLength(0);
  });

  it('moves nothing in a browser that can start animations but not follow them', () => {
    motion = fakeMotion();
    expect(canMove()).toBe(true);
    Reflect.deleteProperty(Element.prototype, 'getAnimations');
    expect(canMove()).toBe(false);
    motion.remove();

    motion = fakeMotion();
    const { allSettled } = Promise;
    Object.assign(Promise, { allSettled: undefined });
    expect(canMove()).toBe(false);
    Object.assign(Promise, { allSettled });
  });

  it('counts a browser without media queries as one that asked for nothing', () => {
    motion = fakeMotion();
    vi.stubGlobal('matchMedia', undefined);
    expect([canMove(), scrollPace()]).toEqual([true, 'smooth']);
    vi.unstubAllGlobals();
  });

  it('moves otherwise, arriving softly unless told how', () => {
    motion = fakeMotion();
    expect(scrollPace()).toBe('smooth');
    play(document.body, FRAMES, 200);
    play(document.body, FRAMES, 180, { easing: BRAKE });
    expect(motion.played.map(({ timing }) => [timing.duration, timing.easing])).toEqual([
      [200, ARRIVE],
      [180, BRAKE],
    ]);
  });

  it('jumps to the last frame before printing, but leaves style sheet animations alone', () => {
    const [scripted, styled] = [
      new FakeAnimation(document.body, [] as never),
      new FakeAnimation(document.body, [] as never),
    ];
    Object.setPrototypeOf(styled, class extends FakeAnimation {}.prototype);
    vi.stubGlobal('Animation', FakeAnimation);
    Object.assign(document, { getAnimations: () => [scripted, styled] });
    finishBeforePrint();
    window.dispatchEvent(new Event('beforeprint'));
    expect([scripted.playState, styled.playState]).toEqual(['finished', 'running']);
    Reflect.deleteProperty(document, 'getAnimations');
    vi.unstubAllGlobals();
  });
});

describe('watching a scene come into view', () => {
  /** 屏幕高 768 */
  let [top, height] = [2000, 200];
  let stop = () => {};
  const cues: Cue[] = [];
  const scrollTo = (next: number) => {
    top = next;
    window.dispatchEvent(new Event('scroll'));
  };
  const watch = (...more: [Parameters<typeof watchScenes>[2]?]) => {
    const scene = document.createElement('div');
    scene.getBoundingClientRect = () => new DOMRect(0, top, 100, height);
    stop = watchScenes([scene], (_, cue) => cues.push(cue), ...more);
  };
  beforeEach(() => {
    vi.useFakeTimers();
    cues.length = 0;
    [top, height] = [2000, 200];
  });
  afterEach(() => {
    stop();
    vi.useRealTimers();
  });

  it('gets it ready at the edge, runs it once most of it has risen into view, and ends it when it leaves', () => {
    watch();
    expect(cues).toEqual(['over']);
    scrollTo(700);
    expect(cues).toEqual(['over', 'ready']);
    scrollTo(500);
    scrollTo(300);
    expect(cues).toEqual(['over', 'ready', 'run']);
    scrollTo(-200);
    expect(cues).toEqual(['over', 'ready', 'run', 'over']);
  });

  it('runs a scene left at the lower edge after a second, but only if most of it can be seen', () => {
    top = 700;
    watch();
    vi.advanceTimersByTime(5000);
    expect(cues).toEqual(['ready']);
    scrollTo(640);
    vi.advanceTimersByTime(500);
    // 又滚回去了，重新算
    scrollTo(700);
    vi.advanceTimersByTime(5000);
    expect(cues).toEqual(['ready']);
    scrollTo(640);
    vi.advanceTimersByTime(1000);
    expect(cues).toEqual(['ready', 'run']);
  });

  it('asks for a share of the screen when the scene is taller than the screen', () => {
    [top, height] = [500, 3000];
    watch({ part: 0.4 });
    expect(cues).toEqual(['ready']);
    scrollTo(330);
    expect(cues).toEqual(['ready', 'run']);
  });
});
