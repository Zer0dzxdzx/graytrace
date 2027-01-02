import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { CaseView } from '../../case/types';
import { fakeMotion } from '../Marks/fakeMotion';
import CaseMap from './CaseMap';
import { manyMessages, SAMPLE, viewOf } from './fixtures';
import type { MapMatch } from './match';
import { textWidth } from './text';

interface DrawOptions {
  selected?: number;
  match?: MapMatch | null;
  note?: string;
}

/** 点了什么就选中什么，和页面里一样 */
function draw(view: CaseView = viewOf(), { selected = 1, match = null, note }: DrawOptions = {}) {
  const onPick = vi.fn();
  function Page({ found }: { found: MapMatch | null }) {
    const [n, setN] = useState(selected);
    const pick = (next: number) => {
      onPick(next);
      setN(next);
    };
    return (
      <>
        <CaseMap
          view={view}
          selected={n}
          match={found}
          describe={(at) => `材料 ${at}，待确认`}
          onPick={pick}
          legend={null}
          note={note}
        />
        <button type="button" onClick={() => setN(2)}>
          别处选了 2
        </button>
      </>
    );
  }
  const { rerender, container, unmount } = render(<Page found={match} />);
  const map = screen.getByRole('group', { name: /^地图：/ });
  return {
    map,
    onPick,
    unmount,
    canvas: container.querySelector<HTMLElement>('.graph-canvas')!,
    filter: (next: MapMatch | null) => rerender(<Page found={next} />),
  };
}

const stops = (map: HTMLElement) => within(map).getAllByRole('button');
const lit = (map: HTMLElement) =>
  Array.from(map.querySelectorAll('[data-lit="true"]')).map((stop) => stop.getAttribute('data-n'));
const width = (map: HTMLElement) => Number(map.getAttribute('width'));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const isOff = (name: string) => button(name).getAttribute('aria-disabled') === 'true';

function onPhone() {
  vi.stubGlobal('innerWidth', 390);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(358);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('CaseMap', () => {
  it('says how much is on the map', () => {
    expect(draw().map).toHaveAccessibleName('地图：3 条材料，3 条连线。按方向键换一条材料');
  });

  it('has one stop for every message and reads out the lines under it', () => {
    const names = stops(draw().map).map((stop) => stop.getAttribute('aria-label'));
    expect(names).toEqual([
      '材料 1，待确认。wx_****abc 引流至 福利群。wx_****abc 使用工具 群控软件',
      '材料 2，待确认',
      '材料 3，待确认。联系方式 **** 引流至 福利群',
    ]);
  });

  it('draws all of a large case at once', () => {
    const { map } = draw(manyMessages(60));
    expect(stops(map)).toHaveLength(60);
    expect(map.querySelectorAll('.graph-stop')).toHaveLength(180);
  });

  it('writes high risk in words, and draws what several messages share as a long stop', () => {
    const { map } = draw();
    const name = within(map).getAllByText('福利群')[0].closest('g')!;
    expect(within(name as unknown as HTMLElement).getByText('高危')).toBeInTheDocument();
    const widthOf = (text: string) =>
      Number(
        within(map)
          .getAllByText(text)[0]
          .closest('g')!
          .querySelector('.graph-stop')!
          .getAttribute('width'),
      );
    expect(widthOf('福利群')).toBeGreaterThan(widthOf('wx_****abc'));
  });

  it('writes the relation type on the line, and an arrow only when it has a direction', () => {
    for (const [relationType, label, arrows] of [
      ['lures_to', '引流至', 1],
      ['same_operator', '同主体', 0],
    ] as const) {
      const { map, unmount } = draw(
        viewOf({ relations: [{ ...SAMPLE.relations[0], relationType }] }),
      );
      const line = within(map).getByText(label).closest('g')!;
      expect(line.querySelectorAll('path[stroke-width="2.6"]')).toHaveLength(arrows);
      unmount();
    }
  });

  it.each([
    ['wx_****abc', 1],
    ['材料 2', 2],
    ['联系方式 ****', 3],
    ['使用工具', 1],
  ])('picks the message that %s came from', (text, n) => {
    const { map, onPick } = draw(viewOf(), { selected: 2 });
    fireEvent.click(within(map).getByText(text));
    expect(onPick).toHaveBeenCalledWith(n);
    expect(lit(map)).toEqual([String(n)]);
  });

  it('draws the branch of the picked message last, so that no other line covers it', () => {
    const { map } = draw(viewOf(), { selected: 3 });
    expect(map.querySelectorAll('.graph-branch--lit').length).toBeGreaterThan(0);
    const branches = Array.from(map.querySelectorAll('.graph-branch'));
    expect(branches.at(-1)).toHaveClass('graph-branch--lit');
  });

  it('is one tab stop, and the arrow keys walk from message to message', () => {
    const { map } = draw();
    expect(stops(map).filter(({ tabIndex }) => tabIndex === 0)).toHaveLength(1);
    act(() => stops(map)[0].focus());
    const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
    const at = () => document.activeElement!.getAttribute('data-n');
    press('ArrowRight');
    expect(at()).toBe('2');
    press('End');
    expect(at()).toBe('3');
    press('ArrowDown');
    expect(at()).toBe('3');
    press('ArrowUp');
    expect(at()).toBe('2');
    press('Home');
    expect(at()).toBe('1');
    expect(document.activeElement).toHaveAttribute('tabindex', '0');
  });

  it('leaves the focus alone when the message is picked somewhere else', () => {
    const { map } = draw();
    const elsewhere = button('别处选了 2');
    act(() => elsewhere.focus());
    fireEvent.click(elsewhere);
    expect(lit(map)).toEqual(['2']);
    expect(elsewhere).toHaveFocus();
  });

  it('zooms with the buttons, up to a limit, and back to the whole map', () => {
    const { map } = draw();
    const start = width(map);
    expect([isOff('缩小'), isOff('看全图')]).toEqual([true, true]);
    fireEvent.click(button('缩小'));
    expect(width(map)).toBe(start);
    fireEvent.click(button('放大'));
    expect(width(map) / start).toBeCloseTo(1.25, 1);
    for (let i = 0; i < 5; i += 1) fireEvent.click(button('放大'));
    expect(isOff('放大')).toBe(true);
    fireEvent.click(button('看全图'));
    expect(width(map)).toBeLessThanOrEqual(956);
    expect(isOff('看全图')).toBe(true);
  });

  it('zooms with the wheel only while Ctrl is held', () => {
    const { map } = draw();
    const start = width(map);
    fireEvent.wheel(map, { deltaY: -100 });
    expect(width(map)).toBe(start);
    fireEvent.wheel(map, { deltaY: -100, ctrlKey: true });
    expect(width(map)).toBeGreaterThan(start);
  });

  it('shows only numbers when a large map is brought into view whole, and goes back to readable text', () => {
    const { map } = draw(manyMessages(60));
    fireEvent.click(button('看全图'));
    expect(within(map).getByText('60')).toBeInTheDocument();
    expect(within(map).queryByText('材料 60')).toBeNull();
    expect(Number(map.getAttribute('height'))).toBeLessThanOrEqual(390);
    fireEvent.click(button('放大'));
    expect(within(map).getByText('材料 60')).toBeInTheDocument();
  });

  it('fades what does not match, and shows the first match without changing what is picked', () => {
    const { map, canvas, filter } = draw(manyMessages(60));
    filter({ entities: new Set(['a-40']), relations: new Set(['r-40']), messages: new Set([40]) });
    expect(canvas.scrollTop).toBeGreaterThan(400);
    expect(lit(map)).toEqual(['1']);
    const faint = Array.from(map.querySelectorAll('.graph-hit--source.graph-hit--faint')).map(
      (stop) => stop.getAttribute('data-n'),
    );
    expect(faint).toHaveLength(58);
    expect(faint).not.toContain('40');
  });

  it('says that there is more further down, unless there is something else to say', () => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(4400);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(390);
    const { canvas } = draw(manyMessages(60));
    expect(screen.getByRole('status')).toHaveTextContent('往下还有');
    expect(canvas).toHaveAttribute('data-below', 'true');
    canvas.scrollTop = 4010;
    fireEvent.scroll(canvas);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(canvas).toHaveAttribute('data-above', 'true');
  });

  it('puts the note in the same line', () => {
    draw(viewOf(), { note: '找到 2 个' });
    expect(screen.getByRole('status')).toHaveTextContent('找到 2 个');
  });

  it('scrolls by dragging with the mouse, which does not count as a click', async () => {
    Element.prototype.setPointerCapture = vi.fn();
    const { map, canvas, onPick } = draw(manyMessages(20));
    canvas.scrollTop = 100;
    const point = (type: string, clientY: number) => {
      const event = new MouseEvent(type, {
        bubbles: true,
        button: 0,
        buttons: type === 'pointerup' ? 0 : 1,
        clientX: 0,
        clientY,
      });
      fireEvent(canvas, Object.assign(event, { pointerType: 'mouse', pointerId: 1 }));
    };
    const stop = within(map).getByText('材料 3');
    point('pointerdown', 200);
    point('pointermove', 198);
    expect(canvas.scrollTop).toBe(100);
    point('pointermove', 150);
    expect(canvas.scrollTop).toBe(150);
    point('pointerup', 150);
    fireEvent.click(stop);
    expect(onPick).not.toHaveBeenCalled();
    await act(
      () =>
        new Promise((done) => {
          setTimeout(done);
        }),
    );
    fireEvent.click(stop);
    expect(onPick).toHaveBeenCalledWith(3);
  });

  it('keeps every name inside the map', () => {
    const { map } = draw(manyMessages(30));
    const [left] = map.getAttribute('viewBox')!.split(' ').map(Number);
    const names = Array.from(map.querySelectorAll('.graph-name'));
    for (const name of names) {
      const half =
        name.getAttribute('text-anchor') === 'middle' ? textWidth(name.textContent!, 16) / 2 : 0;
      expect(Number(name.getAttribute('x')) - half).toBeGreaterThanOrEqual(left);
    }
  });

  it('puts the full name in a tooltip when it had to be cut', () => {
    const long = '一个特别长的群名称放不进一格所以要截短再截短';
    const { map } = draw(
      viewOf({
        entities: SAMPLE.entities.map((entity) =>
          entity.id === 'e-2' ? { ...entity, valueMasked: long } : entity,
        ),
      }),
    );
    const cut = Array.from(map.querySelectorAll('.graph-hit')).filter(
      (stop) => stop.querySelector('title')?.textContent === long,
    );
    expect(cut.length).toBeGreaterThan(0);
    for (const stop of cut)
      expect(stop.querySelector('.graph-name')?.textContent).toMatch(/^一个特.*…短再截短$/);
  });
});

describe('on a phone', () => {
  it('draws the first eight messages, plus the picked one, until asked for all', () => {
    onPhone();
    const { map } = draw(manyMessages(20));
    expect(stops(map)).toHaveLength(8);
    fireEvent.click(button('再画 12 条'));
    expect(stops(map)).toHaveLength(20);
    fireEvent.click(within(map).getByText('材料 15'));
    fireEvent.click(button('只画前 8 条'));
    expect(stops(map).map((stop) => stop.getAttribute('data-n'))).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '15',
    ]);
  });

  it('draws everything when only one more would be left out', () => {
    onPhone();
    expect(stops(draw(manyMessages(9)).map)).toHaveLength(9);
    expect(screen.queryByRole('button', { name: /^再画/ })).toBeNull();
  });
});

describe('motion on the map', () => {
  let motion: ReturnType<typeof fakeMotion>;
  afterEach(() => motion.remove());

  /** 画布滚到哪里，图就在哪里 */
  function placed(canvas: HTMLElement) {
    vi.spyOn(SVGElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(0, -canvas.scrollTop, 900, 400),
    );
  }

  it('glides from the old size to the new one, within a quarter of a second', () => {
    motion = fakeMotion();
    const { map } = draw();
    expect(motion.played).toHaveLength(0);
    fireEvent.click(button('放大'));
    expect(motion.played).toHaveLength(1);
    const [{ element, frames, timing }] = motion.played;
    expect(element).toBe(map);
    expect(String(frames.transform)).toContain('scale(0.8)');
    expect(Number(timing.duration)).toBeLessThanOrEqual(250);
  });

  it('glides to a message in the next row, but not across half of a long map', () => {
    motion = fakeMotion();
    const { map, canvas } = draw(manyMessages(60));
    placed(canvas);
    fireEvent.click(within(map).getByText('材料 20'));
    expect(motion.played).toHaveLength(1);
    fireEvent.click(within(map).getByText('材料 60'));
    expect(motion.played).toHaveLength(1);
  });

  it('counts the move of the canvas itself, which is centred again when it is cut elsewhere', () => {
    motion = fakeMotion();
    const { map, canvas } = draw(manyMessages(60));
    placed(canvas);
    fireEvent.click(within(map).getByText('材料 20'));
    const [{ frames }] = motion.played;
    // 框没动，图往上走了 scrollTop 这么多，就从下面这么远的地方滑上来
    expect(String(frames.transform)).toContain(`translate(0px, ${canvas.scrollTop}px)`);
  });

  it('draws the branch only after another message was picked, not when the page opens', () => {
    motion = fakeMotion();
    const { map } = draw();
    expect(map.querySelector('.graph-branch--new')).toBeNull();
    fireEvent.click(within(map).getByText('材料 3'));
    expect(map.querySelector('.graph-branch--new')).not.toBeNull();
  });

  it('changes at once under reduced motion', () => {
    motion = fakeMotion({ reduced: true });
    const { map } = draw();
    const start = width(map);
    fireEvent.click(button('放大'));
    expect(width(map)).toBeGreaterThan(start);
    expect(motion.played).toHaveLength(0);
  });
});
