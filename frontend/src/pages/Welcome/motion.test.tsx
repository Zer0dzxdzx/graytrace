import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StrictMode } from 'react';
import { act, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { FakeAnimation, fakeMotion } from '../../components/Marks/fakeMotion';

/*
 * jsdom 不排版也不放动画。这里给首屏一份固定的位置，再用假动画记下页面要求放哪些，
 * 检查的是：什么时候放、放几次、被打断以后剩下什么。好不好看要在浏览器里看。
 */

const workbench = vi.hoisted(() => ({ ready: Promise.resolve() as Promise<void> }));
vi.mock('../../Workbench', async () => {
  await workbench.ready;
  return { default: () => null };
});
vi.mock('../Import', () => ({ default: () => null }));

let motion: ReturnType<typeof fakeMotion>;
/** 下面几节用样式表里的关键帧，不经过 animate()，另外记 */
let scenes: FakeAnimation[] = [];
/** 四步和黑话离屏幕上沿多远。默认在屏幕下面，看不见。 */
let below = 5000;
let phone = false;
/** 首屏自己滚上去了多少。小屏幕上结论和反例在第一屏下面 */
let scrolled = 0;
let signTop = 60;
let crossTop = 700;

const running = () => motion.running();
const moved = (frames: Keyframe[]) => frames.flatMap((frame) => Object.keys(frame));

function box(el: Element): [x: number, y: number, width: number, height: number] {
  const nth = (selector: string) => Array.from(document.querySelectorAll(selector)).indexOf(el);
  if (el.matches('.gt-map')) return [0, -scrolled, phone ? 390 : 1440, 800];
  if (el.matches('.gt-end__sign')) return [900, signTop - scrolled, 300, 50];
  if (el.matches('.gt-ring')) return [40, 100 + 80 * nth('.gt-ring'), 24, 24];
  if (el.matches('.gt-pill')) return [200 + 200 * nth('.gt-pill'), 650, 32, 60];
  if (el.matches('.gt-terminus')) return [1000, phone ? 740 : 80, 43, 43];
  if (el.matches('.gt-aside, .gt-aside__cross')) return [1000, crossTop - scrolled, 24, 24];
  return [0, below, 100, 100];
}

/** 路径有多长：把经过的点连起来量，圆角当直线算。 */
function along(d: string) {
  let [x, y, total] = [0, 0, 0];
  for (const [, command, rest] of d.matchAll(/([a-z])([^a-z]*)/gi)) {
    const numbers = (rest.match(/-?[\d.]+/g) ?? []).map(Number);
    const [a, b] = numbers.slice(-2);
    const from = [x, y];
    if (command === 'H') x = a;
    else if (command === 'V') y = a;
    else if (command === 'v') y += a;
    else if (command === 'm' || command === 'l' || command === 'a') [x, y] = [x + a, y + b];
    else [x, y] = [a, b];
    if (command.toUpperCase() !== 'M') total += Math.hypot(x - from[0], y - from[1]);
  }
  return total;
}

const size = (name: 'offsetWidth' | 'offsetHeight', i: 2 | 3) =>
  vi.spyOn(HTMLElement.prototype, name, 'get').mockImplementation(function (this: HTMLElement) {
    return box(this)[i];
  });

/** 装上假动画，再补上 jsdom 量不出来的路径长度和各节自己的关键帧 */
function startMotion(options?: { reduced: boolean }) {
  motion = fakeMotion(options);
  Object.assign(Element.prototype, {
    getAnimations(this: Element) {
      const animation = new FakeAnimation(this, [] as never);
      scenes.push(animation);
      return [animation];
    },
    getTotalLength(this: Element) {
      return along(this.getAttribute('d') ?? '');
    },
  });
}

/** 重新载入页面：开场和各节放过没有，都从头算。 */
async function loadPage() {
  vi.resetModules();
  const { default: Home } = await import('./index');
  const Where = () => <output>{useLocation().pathname + useLocation().search}</output>;
  return (url = '/') =>
    render(
      <StrictMode>
        <MemoryRouter initialEntries={[url]}>
          <Where />
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="*" element={null} />
          </Routes>
        </MemoryRouter>
      </StrictMode>,
    );
}

const started = () => waitFor(() => expect(running().length).toBeGreaterThan(0));
/** 开场要等两帧和字体，多等一会儿确认它没有放 */
const later = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, 120);
      }),
  );
const pick = (i: number) => fireEvent.click(screen.getAllByRole('radio')[i]);
const visibleLines = (root: Element) =>
  Array.from(root.querySelectorAll('[data-line]:not(.gt-line--off)'), (el) =>
    el.getAttribute('data-line'),
  );
const scrollTo = (top: number) => {
  below = top;
  fireEvent.scroll(window);
};
const scrollHero = async (by: number) => {
  scrolled = by;
  await act(async () => {
    fireEvent.scroll(window);
  });
};
/** 把正在放的都放完，再等一等跟着它走的那些 */
const finish = async () => {
  motion.finish();
  await act(async () => undefined);
};
/** 反例的虚线和叉在不在放 */
const failing = (root: Element) =>
  running().filter(
    ({ element }) =>
      element.matches('[data-mask="aside"]') ||
      root.querySelector('.gt-aside__cross')!.contains(element),
  );

beforeEach(() => {
  scenes = [];
  below = 5000;
  phone = false;
  scrolled = 0;
  signTop = 60;
  crossTop = 700;
  workbench.ready = Promise.resolve();
  startMotion();
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return new DOMRect(...box(this));
  });
  size('offsetWidth', 2);
  size('offsetHeight', 3);
});

afterEach(() => {
  motion.remove();
  Reflect.deleteProperty(Element.prototype, 'getTotalLength');
});

describe('the opening line', () => {
  it('waits on its first frame, then reaches the phrases, the steps and the conclusion in that order', async () => {
    const show = await loadPage();
    const { container } = show();
    expect(running()).toHaveLength(0);
    await started();

    const inked = Array.from(
      container.querySelectorAll('.gt-ink'),
      (el) => running().find((a) => a.element === el && 'strokeDashoffset' in a.frames[0])!,
    );
    const reached = inked.map(({ timing }) => Number(timing.delay));
    expect(reached).toHaveLength(9);
    expect(reached).toEqual([...reached].sort((a, b) => a - b));
    expect(Math.max(...running().map(({ ends }) => ends))).toBeLessThanOrEqual(1800);
    expect(inked[8].ends).toBe(Math.max(...running().map(({ ends }) => ends)));
    // 从几处原文上慢慢走过，看得出是从这几句话出发的
    reached.slice(1, 4).forEach((at, i) => expect(at - reached[i]).toBeGreaterThan(90));
  });

  it('checks the planted claim before it rejects it, and closes the conclusion last', async () => {
    const show = await loadPage();
    const { container } = show();
    await started();
    const check = running().find(
      ({ element }) => element === container.querySelectorAll('.gt-pill')[3],
    )!;
    const dashes = running().find(
      ({ element, frames }) =>
        element.matches('[data-mask="aside"]') && moved(frames).includes('strokeDashoffset'),
    )!;
    const cross = failing(container).filter(
      ({ element }) => element.tagName === 'path' && !element.matches('[data-mask]'),
    );
    expect(Number(dashes.timing.delay)).toBeGreaterThanOrEqual(check.ends - 40);
    expect(cross).toHaveLength(2);
    cross.forEach(({ timing }) =>
      expect(Number(timing.delay)).toBeGreaterThanOrEqual(dashes.ends - 1),
    );
    expect(Math.max(...cross.map(({ ends }) => ends))).toBeLessThan(
      Math.max(...running().map(({ ends }) => ends)) - 100,
    );
  });

  it('holds its first frame until the conclusion is on the screen', async () => {
    phone = true;
    signTop = 900;
    crossTop = 1300;
    const show = await loadPage();
    show();
    await later();
    expect(running()).toHaveLength(0);
    expect(motion.played.some(({ playState }) => playState === 'paused')).toBe(true);

    await scrollHero(100);
    expect(running()).toHaveLength(0);
    await scrollHero(200);
    expect(running().length).toBeGreaterThan(0);
  });

  it('is skipped, not saved for later, when the page opens further down', async () => {
    scrolled = 3000;
    const show = await loadPage();
    show();
    await later();
    await scrollHero(0);
    await later();
    expect(running()).toHaveLength(0);
    expect(motion.played.every(({ playState }) => playState === 'idle')).toBe(true);
  });

  it('does not keep the page waiting when the reader starts just below the conclusion', async () => {
    phone = true;
    signTop = 700;
    crossTop = 1200;
    scrolled = 790;
    below = 300;
    const show = await loadPage();
    const { container } = show();
    await later();
    expect(container.querySelector('.gt-relation')).toHaveAttribute('data-play', 'run');
  });

  it('leaves the planted claim out when its cross is below the fold, and plays it once it is in view', async () => {
    crossTop = 760;
    const show = await loadPage();
    const { container } = show();
    await started();
    expect(failing(container)).toHaveLength(0);

    await scrollHero(100);
    // 开场还没放完，先等着
    expect(failing(container)).toHaveLength(0);
    await finish();
    expect(failing(container).length).toBeGreaterThan(0);
  });

  it('leaves nothing behind and animates nothing that moves the layout', async () => {
    const show = await loadPage();
    show();
    await started();

    const allowed = [
      'offset',
      'easing',
      'visibility',
      'strokeDasharray',
      'strokeDashoffset',
      'transform',
      'borderColor',
    ];
    running().forEach(({ frames, timing }) => {
      expect(timing.fill).toBe('backwards');
      expect(allowed).toEqual(expect.arrayContaining(moved(frames)));
    });
  });

  it('plays once per page load, not on return or on a language change', async () => {
    const show = await loadPage();
    const { unmount } = show();
    await started();
    unmount();
    expect(running()).toHaveLength(0);

    show();
    await later();
    fireEvent.click(screen.getByRole('link', { name: 'EN' }));
    await later();
    expect(running()).toHaveLength(0);
  });

  it('gives way at once to a pick made before it starts', async () => {
    const show = await loadPage();
    show();
    pick(1);
    const change = running();
    expect(change.length).toBeGreaterThan(0);
    await later();
    expect(running()).toEqual(change);
  });
});

describe('picking another conclusion', () => {
  it('never queues: each pick cancels the one before, and the last one is what stays', async () => {
    const show = await loadPage();
    const { container } = show();
    await started();

    [1, 2, 3, 0, 3, 1].forEach((i) => {
      const before = running();
      pick(i);
      before.forEach(({ playState }) => expect(playState).toBe('idle'));
    });

    expect(visibleLines(container)).toEqual([
      'others',
      'lures',
      'transacts',
      'stop',
      'aside',
      'source',
    ]);
    expect(Math.max(...running().map(({ ends }) => ends))).toBeLessThanOrEqual(1300);
    expect(container.querySelectorAll('.gt-map .gt-line--source')).toHaveLength(1);
  });

  it('keeps the blue line in place from one conclusion to the next', async () => {
    const show = await loadPage();
    const { container } = show();
    await started();
    await finish();
    pick(1);

    expect(running().map(({ element }) => element.getAttribute('class'))).toEqual([
      'gt-line--pulse',
    ]);
    expect(visibleLines(container)).toContain('source');
  });

  it('keeps the pale line under the blue one on the way back from the planted claim', async () => {
    const show = await loadPage();
    const { container } = show();
    await started();
    await finish();
    pick(3);
    await finish();
    pick(0);

    const [pale, blue] = ['all', 'source'].map(
      (key) => running().find(({ element }) => element.matches(`[data-line="${key}"]`))!,
    );
    expect(pale.frames.every(({ visibility }) => visibility === 'visible')).toBe(true);
    expect(pale.ends).toBeGreaterThanOrEqual(blue.ends);
    expect(container.querySelectorAll('.gt-pill')).toHaveLength(4);
    expect(running().some(({ element }) => element.matches('.gt-pill'))).toBe(false);
  });

  it('stops the dashes of the planted claim before its cross, with no blue line', async () => {
    const show = await loadPage();
    const { container } = show();
    await started();
    pick(3);

    expect(visibleLines(container)).toEqual(['all', 'lures', 'transacts', 'stop', 'sign']);
    const dashes = running().find(
      ({ element, frames }) =>
        element.matches('[data-mask="sign"]') && moved(frames).includes('strokeDashoffset'),
    )!;
    const cross = running().filter(
      ({ element }) => element.closest('.gt-terminus') && element.tagName === 'path',
    );
    expect(cross).toHaveLength(2);
    cross.forEach(({ timing }) =>
      expect(Number(timing.delay)).toBeGreaterThanOrEqual(dashes.ends - 1),
    );
    // 蓝线差不多收完了才驳回，四步那几站不动。画叉之前，框的边上不能先有一个缺口
    const blue = running().find(({ element }) => element.matches('[data-line="source"]'))!;
    expect(Number(dashes.timing.delay)).toBeGreaterThanOrEqual(blue.ends - 60);
    expect(running().some(({ element }) => element.matches('.gt-pill'))).toBe(false);
    const hidden = running().find(({ element }) => element.matches('svg.gt-terminus'))!;
    expect(hidden.frames[0].visibility).toBe('hidden');
    expect(Number(hidden.timing.delay)).toBeCloseTo(0, -1);
    expect(hidden.ends).toBeCloseTo(dashes.ends, 5);
  });
});

describe('looking at the evidence', () => {
  it('lights the phrases from the last one back to the first', async () => {
    const show = await loadPage();
    const { container } = show();
    await started();
    fireEvent.click(screen.getByRole('button', { name: '看这 4 处原文依据' }));

    const lit = Array.from(container.querySelectorAll('.gt-stops li'), (li) =>
      Number(
        running().find(({ element }) => li.contains(element) && element.tagName === 'MARK')!.ends,
      ),
    );
    expect(lit).toHaveLength(4);
    expect(lit).toEqual([...lit].sort((a, b) => b - a));
    // 一处一处地亮，隔得开才看得出先后
    lit.slice(1).forEach((at, i) => expect(lit[i] - at).toBeGreaterThanOrEqual(70));
    expect(lit[0]).toBeLessThanOrEqual(650);
  });
});

describe('the sections below', () => {
  const scene = (root: Element) => root.querySelector('.gt-relation')!;

  it('are complete until they come into view, play once, and end complete', async () => {
    const show = await loadPage();
    const { container } = show();
    await started();
    await finish();
    expect(container.querySelector('[data-play]')).toBeNull();

    scrollTo(window.innerHeight - 10);
    expect(scene(container)).toHaveAttribute('data-play', 'ready');
    scrollTo(200);
    expect(scene(container)).toHaveAttribute('data-play', 'run');
    await act(async () => scenes.forEach((scene) => scene.finish()));
    expect(scene(container)).not.toHaveAttribute('data-play');

    scrollTo(5000);
    scrollTo(200);
    expect(container.querySelector('[data-play]')).toBeNull();
  });

  it('finish at once when they leave the screen, and do not wait for ever at its edge', async () => {
    const show = await loadPage();
    const { container } = show();
    await started();
    await finish();
    vi.useFakeTimers();
    try {
      // 只露出一条边，等多久都不放；露出大半，停一秒就放
      scrollTo(window.innerHeight - 10);
      vi.advanceTimersByTime(5000);
      expect(scene(container)).toHaveAttribute('data-play', 'ready');
      scrollTo(window.innerHeight - 70);
      vi.advanceTimersByTime(1000);
      expect(scene(container)).toHaveAttribute('data-play', 'run');
      scrollTo(5000);
      expect(container.querySelector('[data-play], [data-live]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('wait for the opening, so that only one thing moves at a time', async () => {
    const show = await loadPage();
    const { container } = show();
    await started();
    scrollTo(200);
    expect(scene(container)).toHaveAttribute('data-play', 'ready');
    await finish();
    expect(scene(container)).toHaveAttribute('data-play', 'run');
  });

  it('start again from the beginning when the reader left halfway', async () => {
    const show = await loadPage();
    const { container } = show();
    await started();
    await finish();
    scrollTo(200);
    await act(async () => scenes.forEach((scene) => scene.cancel()));
    scrollTo(5000);
    expect(scene(container)).not.toHaveAttribute('data-play');
    scrollTo(200);
    expect(scene(container)).toHaveAttribute('data-play', 'run');
  });
});

describe('with reduced motion', () => {
  beforeEach(() => startMotion({ reduced: true }));

  it('shows the finished drawing and sections, and starts nothing', async () => {
    const show = await loadPage();
    const { container } = show();
    await later();
    scrollTo(200);
    pick(3);
    pick(0);

    expect(motion.played).toEqual([]);
    expect(container.querySelector('[data-play], [data-live]')).toBeNull();
    expect(visibleLines(container)).toEqual([
      'others',
      'lures',
      'transacts',
      'stop',
      'aside',
      'source',
    ]);
  });

  it('lights the evidence at once', async () => {
    const show = await loadPage();
    const { container } = show();
    fireEvent.click(screen.getByRole('button', { name: '看这 4 处原文依据' }));

    expect(container.querySelector('.gt-stops--traced')).toBeInTheDocument();
    expect(motion.played).toEqual([]);
  });
});

describe('in a browser that cannot list its animations', () => {
  it('shows the finished drawing and sections', async () => {
    Reflect.deleteProperty(Element.prototype, 'getAnimations');
    const show = await loadPage();
    const { container } = show();
    await later();
    scrollTo(200);
    pick(3);
    pick(0);

    expect(motion.played).toEqual([]);
    expect(container.querySelector('[data-play], [data-live]')).toBeNull();
    expect(visibleLines(container)).toEqual([
      'others',
      'lures',
      'transacts',
      'stop',
      'aside',
      'source',
    ]);
  });
});

describe('on a phone', () => {
  it('keeps the planted claim for when it is in view', async () => {
    phone = true;
    signTop = 700;
    crossTop = 1200;
    const show = await loadPage();
    const { container } = show();
    await started();
    expect(failing(container)).toHaveLength(0);
    await finish();
    await scrollHero(700);
    expect(failing(container).length).toBeGreaterThan(0);

    // 只放一次
    await finish();
    await scrollHero(0);
    await scrollHero(700);
    expect(running()).toHaveLength(0);
  });
});

describe('the demo button', () => {
  const button = () => screen.getAllByRole('link', { name: '跑一遍样例' })[0];

  it('stays pressed for as long as the workbench is loading, then opens it', async () => {
    let arrive!: () => void;
    workbench.ready = new Promise((resolve) => {
      arrive = resolve;
    });
    const show = await loadPage();
    show();

    fireEvent.click(button());
    expect(button()).toHaveAttribute('aria-busy', 'true');
    await later();
    expect(screen.getByRole('status')).toHaveTextContent(/^\/$/);

    await act(async () => arrive());
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('/import?demo=1'));
  });

  it('leaves a click for a new tab to the browser', async () => {
    const show = await loadPage();
    show();
    const click = createEvent.click(button(), { ctrlKey: true });
    // jsdom 不会打开新标签页，在最外层拦下来，只看按钮自己有没有拦
    let taken = true;
    window.addEventListener(
      'click',
      (event) => {
        taken = event.defaultPrevented;
        event.preventDefault();
      },
      { once: true },
    );
    fireEvent(button(), click);

    expect(taken).toBe(false);
    expect(button()).not.toHaveAttribute('aria-busy');
  });
});
