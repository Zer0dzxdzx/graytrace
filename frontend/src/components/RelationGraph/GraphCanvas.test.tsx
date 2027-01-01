import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import type { AnalysisRunResult } from '../../api/analyze';
import { useGraphStore } from '../../store/graphStore';
import { FakeAnimation, fakeMotion } from '../Marks/fakeMotion';
import { SAMPLE } from './fixtures';
import GraphCanvas from './GraphCanvas';
import { layoutMap, ROW_GAP } from './layout';
import { buildModel, selectSources } from './model';
import { textWidth } from './text';
import { usePick, type PickKind, type PickView } from './usePick';

const ALL = { query: '', types: [], relationTypes: [], timeRange: null, showLoose: false };

function draw(data: AnalysisRunResult = SAMPLE, picked?: [PickKind, string]) {
  const model = buildModel(data);
  const { result } = renderHook(() => usePick(data));
  const view = picked ? { kind: picked[0], id: picked[1], quotes: [], why: null, numbers: new Set([1]), entityIds: new Set([picked[1]]) } : result.current.view;
  const onPick = vi.fn();
  const sources = selectSources(model, ALL);
  const utils = render(<GraphCanvas model={model} sources={sources} view={view} onPick={onPick} legend={null} />);
  return { onPick, map: screen.getByTestId('relation-graph'), ...utils };
}

/** 六十条材料，每条一人连一个群 */
function many(count: number): AnalysisRunResult {
  const list = Array.from({ length: count }, (_, i) => i + 1);
  return {
    ...SAMPLE,
    cleanIntels: list.map((n) => ({ ...SAMPLE.cleanIntels[0], id: `ci-${n}`, rawIntelId: `ri-${n}` })),
    entities: list.flatMap((n) => [
      { ...SAMPLE.entities[0], id: `a-${n}`, valueMasked: `wx_****${n}`, evidenceIds: [`ev-${n}`] },
      { ...SAMPLE.entities[1], id: `g-${n}`, valueMasked: `群 ${n}`, evidenceIds: [`ev-${n}`] },
    ]),
    relations: list.map((n) => ({ ...SAMPLE.relations[0], id: `r-${n}`, sourceEntityId: `a-${n}`, targetEntityId: `g-${n}`, evidenceIds: [`ev-${n}`] })),
    evidenceItems: list.map((n) => ({ ...SAMPLE.evidenceItems[0], id: `ev-${n}`, sourceIntelId: `ri-${n}` })),
    riskFindings: [],
  };
}

function setWidth(width: number) {
  return vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
}

const named = (map: HTMLElement, name: string | RegExp) => within(map).getByRole('button', { name });
const focusedLabel = () => document.activeElement?.getAttribute('aria-label');

beforeEach(() => {
  vi.restoreAllMocks();
  useGraphStore.getState().resetGraphStore();
});

describe('GraphCanvas', () => {
  it('says how much is on the map', () => {
    expect(draw().map).toHaveAccessibleName(/3 条材料，3 条关系/);
  });

  it('draws every message, entity and relation as a button', () => {
    const { map } = draw();
    expect(within(map).getAllByRole('button', { name: /^材料 \d/ })).toHaveLength(3);
    expect(within(map).getAllByRole('button', { name: /条关系$/ })).toHaveLength(5);
    expect(within(map).getAllByRole('button', { name: /^关系：/ })).toHaveLength(3);
  });

  it('draws all of a large result at once', () => {
    const { map } = draw(many(60));
    expect(within(map).getAllByRole('button', { name: /^材料 \d/ })).toHaveLength(60);
    expect(within(map).getAllByRole('button', { name: /^关系：/ })).toHaveLength(60);
  });

  it('says high risk and shared messages in words, not only by shape and colour', () => {
    const { map } = draw();
    // 两条材料都连到它，各画一次
    const shared = within(map).getAllByRole('button', { name: '福利群，群组，高危，出自材料 1、3，2 条关系' });
    expect(shared).toHaveLength(2);
    expect(within(shared[0]).getByText('高危')).toBeInTheDocument();
  });

  it('writes the relation type and confidence on the line, and an arrow only when it has a direction', () => {
    const arrows = (relationType: 'lures_to' | 'same_operator') => {
      const { map, unmount } = draw({ ...SAMPLE, relations: [{ ...SAMPLE.relations[0], relationType }] });
      const line = named(map, /^关系：/);
      const text = line.querySelector('text')!.textContent;
      const count = line.querySelectorAll('path[stroke-width="2.6"]').length;
      unmount();
      return [text, count];
    };
    expect(arrows('lures_to')).toEqual(['引流至 90%', 1]);
    expect(arrows('same_operator')).toEqual(['同主体 90%', 0]);
  });

  it.each<[string | RegExp, PickKind, string]>([
    [/^wx_\*{4}abc，/, 'entity', 'e-1'],
    [/^材料 2，/, 'source', '2'],
    [/^关系：联系方式/, 'relation', 'r-3'],
  ])('picks %s with a click, Enter or space', (name, kind, id) => {
    const { map, onPick } = draw();
    fireEvent.click(named(map, name));
    fireEvent.keyDown(named(map, name), { key: 'Enter' });
    fireEvent.keyDown(named(map, name), { key: ' ' });
    expect(onPick.mock.calls).toEqual([[kind, id], [kind, id], [kind, id]]);
  });

  it('marks the picked item and lights its message', () => {
    const { map } = draw(SAMPLE, ['entity', 'e-1']);
    expect(within(map).getAllByRole('button', { pressed: true })).toEqual([named(map, /^wx_/)]);
    expect(named(map, /^材料 1，/)).toHaveAttribute('data-lit', 'true');
    expect(named(map, /^材料 2，/)).toHaveAttribute('data-lit', 'false');
  });

  it('marks nothing when nothing is picked', () => {
    const data = { ...SAMPLE, cleanIntels: [], riskFindings: [], evidenceItems: [] };
    const { map } = draw(data);
    expect(within(map).queryAllByRole('button', { pressed: true })).toEqual([]);
    expect(map.querySelector('[data-lit="true"], [data-marked="true"]')).toBeNull();
  });

  it('is one tab stop, and arrow keys walk through it', () => {
    const { map } = draw();
    expect(within(map).getAllByRole('button').filter((item) => item.tabIndex === 0)).toHaveLength(1);
    act(() => named(map, /^材料 1，/).focus());
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(focusedLabel()).toMatch(/条关系$/);
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    expect(focusedLabel()).toBe('关系：联系方式 **** 引流至 福利群，60%');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(focusedLabel()).toBe('关系：联系方式 **** 引流至 福利群，60%');
    fireEvent.keyDown(document.activeElement!, { key: 'Home' });
    expect(focusedLabel()).toBe('材料 1，看原文');
    expect(document.activeElement).toHaveAttribute('tabindex', '0');
  });

  /** 图外面那一层，宽度写在它上面 */
  const sheet = (map: HTMLElement) => map.parentElement!;

  it('zooms with the buttons and with the keyboard, up to twice the size', () => {
    const { map } = draw();
    const zoomIn = screen.getByRole('button', { name: '放大' });
    fireEvent.click(zoomIn);
    expect(sheet(map).style.width).toBe('125%');
    fireEvent.keyDown(named(map, /^材料 1，/), { key: '0' });
    expect(sheet(map).style.width).toBe('100%');
    for (let i = 0; i < 5; i += 1) fireEvent.keyDown(named(map, /^材料 1，/), { key: '+' });
    expect(sheet(map).style.width).toBe('200%');
    expect(zoomIn).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '看全图' }));
    expect(sheet(map).style.width).toBe('100%');
  });

  it('cannot zoom out when the whole map is already in view', () => {
    draw();
    expect(screen.getByRole('button', { name: '缩小' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '看全图' })).toBeDisabled();
  });

  it('zooms with the wheel only while Ctrl is held', () => {
    const { map } = draw();
    fireEvent.wheel(map, { deltaY: -100 });
    expect(sheet(map).style.width).toBe('100%');
    fireEvent.wheel(map, { deltaY: -100, ctrlKey: true });
    expect(sheet(map).style.width).toBe('125%');
  });

  it('draws the first eight messages on a phone, plus the picked one, until asked for all', () => {
    setWidth(350);
    const data = many(20);
    const { map } = draw(data, ['source', '1']);
    const count = () => within(map).getAllByRole('button', { name: /^材料 \d/ }).length;
    expect(count()).toBe(8);
    fireEvent.click(screen.getByRole('button', { name: '画出全部 20 条材料' }));
    expect(count()).toBe(20);
    fireEvent.click(screen.getByRole('button', { name: '只画前 8 条' }));
    expect(count()).toBe(8);
  });

  it('brings the picked item back into view when more entities are drawn', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const top = this.classList.contains('graph-canvas') ? 0 : 900;
      return { top, bottom: top + 100, left: 0, right: 10 } as DOMRect;
    });
    const data = many(20);
    const model = buildModel(data);
    const { result: pick } = renderHook(() => usePick(data));
    act(() => pick.current.pick('source', '15'));
    const canvas = (filter: typeof ALL) => <GraphCanvas model={model} sources={selectSources(model, filter)} view={pick.current.view} onPick={vi.fn()} legend={null} />;
    const { container, rerender } = render(canvas(ALL));
    const frame = container.querySelector('.graph-canvas')!;
    frame.scrollTop = 0;
    rerender(canvas({ ...ALL, showLoose: true }));
    expect(frame.scrollTop).toBe(900);
  });

  it('ends on a whole row when the map is taller than its frame, and says how many messages are left', () => {
    const real = window.getComputedStyle;
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => (
      element.classList.contains('graph-canvas') ? { maxHeight: '440px' } as CSSStyleDeclaration : real(element, pseudo)));
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(440);
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(4400);
    const { map } = draw(many(60));
    const frame = map.closest<HTMLElement>('.graph-canvas')!;
    expect(parseFloat(frame.style.height)).toBeLessThanOrEqual(440);
    expect(parseFloat(frame.style.height)).toBeGreaterThan(200);
    const more = screen.getByRole('button', { name: /^下面还有 \d+ 条材料$/ });
    frame.scrollTo = vi.fn();
    fireEvent.click(more);
    // 从没露全的那一行开始看，不从半行开始
    const { rows, height } = layoutMap(selectSources(buildModel(many(60)), ALL), 940);
    const [{ top }] = vi.mocked(frame.scrollTo).mock.calls[0] as unknown as [ScrollToOptions];
    const starts = rows.map((bottom) => (bottom + ROW_GAP) * (4400 / height));
    expect(starts.map(Math.round)).toContain(Math.round(top!));
    expect(rows[starts.findIndex((start) => Math.round(start) === Math.round(top!))] * (4400 / height)).toBeLessThanOrEqual(440);
    frame.scrollTop = 3960;
    fireEvent.scroll(frame);
    fireEvent.click(screen.getByRole('button', { name: '回到第一条材料' }));
    expect(frame.scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 0 }));
  });

  it('keeps the text of the first stop on each row inside the map', () => {
    const { map } = draw({ ...SAMPLE, cleanIntels: Array.from({ length: 30 }, (_, i) => ({ ...SAMPLE.cleanIntels[0], id: `ci-${i}`, rawIntelId: `x-${i}` })), relations: [], evidenceItems: [], riskFindings: [] });
    const stops = within(map).getAllByRole('button', { name: /^材料 \d/ });
    for (const text of stops.flatMap((stop) => Array.from(stop.querySelectorAll('text')))) {
      expect(Number(text.getAttribute('x'))).toBeGreaterThanOrEqual(textWidth(text.textContent!, Number(text.getAttribute('font-size'))) / 2);
    }
  });

  it('puts the full name in a tooltip when it had to be cut', () => {
    const long = '一个特别长的群名称放不进一格所以要截短';
    const { map } = draw({ ...SAMPLE, entities: SAMPLE.entities.map((entity) => (entity.id === 'e-2' ? { ...entity, valueMasked: long } : entity)) });
    const station = within(map).getAllByRole('button', { name: new RegExp(`^${long}，`) })[0];
    expect(station.querySelector('title')?.textContent).toBe(long);
    expect(station.querySelector('.graph-name')?.textContent).toMatch(/…$/);
  });
});

describe('motion on the map', () => {
  let motion: ReturnType<typeof fakeMotion>;
  const lay = (map: HTMLElement) => map.querySelectorAll('.graph-lay').length;
  const viewOf = (number: number): PickView => ({ kind: 'source', id: `c-${number}`, quotes: [], why: null, numbers: new Set([number]), entityIds: new Set() });

  /** 能换选中的图，用法和页面里一样 */
  function mount(data: AnalysisRunResult, number = 1) {
    const model = buildModel(data);
    const sources = selectSources(model, ALL);
    const canvas = (n: number) => <StrictMode><GraphCanvas model={model} sources={sources} view={viewOf(n)} onPick={vi.fn()} legend={null} /></StrictMode>;
    const utils = render(canvas(number));
    return { ...utils, map: screen.getByTestId('relation-graph'), pick: (n: number) => utils.rerender(canvas(n)) };
  }

  /** 样式表里的动画不经过 animate()，这里替每条正在铺的线各放一个假的，由测试决定什么时候放完 */
  let lines: FakeAnimation[] = [];
  const startMotion = () => {
    motion = fakeMotion();
    lines = [];
    const own = Element.prototype.getAnimations;
    Object.assign(Element.prototype, {
      getAnimations(this: Element, options?: { subtree?: boolean }) {
        if (!options?.subtree) return own.call(this);
        lines = Array.from(this.querySelectorAll('.graph-lay'), (line) => new FakeAnimation(line, [] as never));
        return lines;
      },
    });
  };
  const arrive = () => act(async () => lines.forEach((line) => line.finish()));
  /** 图离屏幕上沿多远 */
  let top = 0;
  const scrollTo = (next: number) => {
    top = next;
    fireEvent.scroll(window);
  };

  beforeEach(() => {
    sessionStorage.clear();
    vi.useFakeTimers();
    top = 200;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, top, 1000, 400));
  });
  afterEach(() => {
    vi.useRealTimers();
    motion.remove();
  });

  it('lays the lines once per analysis, and not again on a later visit', async () => {
    startMotion();
    const first = mount(SAMPLE);
    expect(lay(first.map)).toBeGreaterThan(0);
    await arrive();
    expect(lay(first.map)).toBe(0);
    first.unmount();

    const again = mount(SAMPLE);
    expect(lay(again.map)).toBe(0);
    again.unmount();

    const fresh = { ...SAMPLE, cleanIntels: SAMPLE.cleanIntels.map((intel) => ({ ...intel, id: `new-${intel.id}` })) };
    expect(lay(mount(fresh).map)).toBeGreaterThan(0);
  });

  it('ends when the last line has arrived, however late the computer was to begin', async () => {
    startMotion();
    const { map } = mount(SAMPLE);
    await act(async () => { vi.advanceTimersByTime(1200); });
    await act(async () => lines.slice(1).forEach((line) => line.finish()));
    expect(lay(map)).toBeGreaterThan(0);
    await arrive();
    expect(lay(map)).toBe(0);
  });

  it('keeps the lines back until enough of the map is on the screen', async () => {
    startMotion();
    top = 2000;
    const { map } = mount(SAMPLE);
    const held = () => map.closest('.graph-frame')!.classList.contains('graph-frame--wait');
    // 没进过屏幕的图是画完的，截图和打印不会缺线
    expect(lay(map)).toBe(0);
    scrollTo(window.innerHeight - 20);
    expect([lay(map) > 0, held()]).toEqual([true, true]);
    scrollTo(300);
    expect([lay(map) > 0, held()]).toEqual([true, false]);
    await arrive();
    expect(lay(map)).toBe(0);
  });

  it('starts again from the beginning after leaving halfway', () => {
    startMotion();
    const { map } = mount(SAMPLE);
    scrollTo(2000);
    expect(lay(map)).toBe(0);
    scrollTo(200);
    expect(lay(map)).toBeGreaterThan(0);
  });

  it('glides from the old size to the new one when zooming', async () => {
    startMotion();
    const { map } = mount(SAMPLE);
    await arrive();
    fireEvent.click(screen.getByRole('button', { name: '放大' }));
    // 动的是整张图，不是图里面的一组：不用每一帧重画
    expect(motion.running().map(({ element }) => element)).toEqual([map]);
    const [glide] = motion.running();
    fireEvent.click(screen.getByRole('button', { name: '放大' }));
    expect(glide.playState).toBe('idle');
    expect(motion.running()).toHaveLength(1);
  });

  it('takes no longer for many messages than for a few', () => {
    startMotion();
    const { map } = mount(many(60));
    const ends = Array.from(map.querySelectorAll<SVGPathElement>('.graph-lay')).map(({ style }) => parseFloat(style.animationDelay) + parseFloat(style.animationDuration));
    expect(ends.length).toBeGreaterThan(60);
    expect(Math.max(...ends)).toBeLessThanOrEqual(700);
    // 名字和站一直都在，只有线是后来画上的
    expect(within(map).getAllByRole('button', { name: /^材料 \d/ })).toHaveLength(60);
  });

  it('shows the finished map at once under reduced motion', () => {
    motion = fakeMotion({ reduced: true });
    const { map, pick } = mount(SAMPLE);
    expect(lay(map)).toBe(0);
    pick(3);
    expect(map.querySelectorAll('.graph-branch--lit').length).toBeGreaterThan(0);
    expect(motion.played).toHaveLength(0);
  });

  it('finishes the laying as soon as something is picked and draws only the new branch', () => {
    startMotion();
    const { map, pick } = mount(SAMPLE);
    pick(3);
    expect(map.querySelectorAll('.graph-lay:not(.graph-branch--lit)')).toHaveLength(0);
    expect(map.querySelectorAll('.graph-branch--lit').length).toBeGreaterThan(0);
    expect(lay(map)).toBe(map.querySelectorAll('.graph-branch--lit').length);
  });

  it('keeps only the last of several quick picks lit', async () => {
    startMotion();
    const { map, pick } = mount(SAMPLE);
    await arrive();
    const litAfter = (n: number) => {
      pick(n);
      return Array.from(map.querySelectorAll('.graph-branch--lit')).map((path) => path.getAttribute('d'));
    };
    const only = litAfter(3);
    litAfter(1);
    litAfter(2);
    expect(only.length).toBeGreaterThan(0);
    expect(litAfter(3)).toEqual(only);
    expect(lay(map)).toBe(only.length);
  });
});
