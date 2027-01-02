import { describe, expect, it } from 'vitest';
import { manyMessages, SAMPLE, viewOf } from './fixtures';
import {
  cutAt,
  planMap,
  planOverview,
  planPage,
  READABLE,
  scrollFor,
  zoomAround,
  type Room,
} from './fit';
import { mapSources } from './sources';
import { entityWidth } from './text';

const DESK: Room = { width: 956, height: 390 };
const SMALL_DESK: Room = { width: 800, height: 230 };
/** 窗口刚过手机的断点，右栏还在旁边 */
const NARROW: Room = { width: 500, height: 320 };
const PHONE: Room = { width: 358, height: Infinity };

function planned(view = viewOf(), room = DESK, plan = planMap) {
  const widths = new Map(view.entities.map((entity) => [entity.id, entityWidth(entity)]));
  return plan(mapSources(view), (id) => widths.get(id)!, room);
}

describe('planMap', () => {
  it.each([DESK, { width: 800, height: 300 }, { width: 1400, height: 560 }])(
    'shows a few messages whole at %o',
    (room) => {
      const { bounds, scale } = planned(viewOf(), room);
      expect(bounds.width * scale).toBeLessThanOrEqual(room.width + 1);
      expect(bounds.height * scale).toBeLessThanOrEqual(room.height + 1);
      expect(scale).toBeGreaterThanOrEqual(READABLE);
    },
  );

  it.each([10, 30, 60])(
    'keeps the text of %i messages at 13px or more, and never scrolls sideways',
    (count) => {
      for (const room of [DESK, SMALL_DESK, NARROW]) {
        const { bounds, scale } = planned(manyMessages(count), room);
        expect(scale * 16).toBeGreaterThanOrEqual(13 - 0.001);
        expect(bounds.width * scale).toBeLessThanOrEqual(room.width + 1);
      }
    },
  );

  it('runs down the page on a phone and uses the full width at most', () => {
    const { layout, bounds, scale } = planned(manyMessages(8), PHONE);
    expect(layout.vertical).toBe(true);
    expect(bounds.width * scale).toBeLessThanOrEqual(PHONE.width + 1);
  });

  it('leaves room for everything that is written, also at the edges', () => {
    for (const room of [DESK, PHONE]) {
      const { layout, bounds } = planned(viewOf(), room);
      for (const { x, half } of layout.stations) {
        expect(x - half).toBeGreaterThan(bounds.left);
        expect(x + half).toBeLessThan(bounds.left + bounds.width);
      }
    }
  });
});

describe('planPage', () => {
  it('takes as few rows as a readable size allows, and never draws larger than life', () => {
    for (const width of [656, 676, 900]) {
      const { layout, bounds, scale } = planned(viewOf(), { width, height: 0 }, (a, b, room) =>
        planPage(a, b, room.width),
      );
      expect(layout.rows).toHaveLength(1);
      expect(scale).toBeGreaterThanOrEqual(READABLE);
      expect(scale).toBeLessThanOrEqual(1);
      expect(bounds.width * scale).toBeLessThanOrEqual(width + 1);
    }
  });
});

describe('planOverview', () => {
  it('brings sixty messages into view at once', () => {
    const { bounds, scale } = planned(manyMessages(60), DESK, planOverview);
    expect(bounds.width * scale).toBeLessThanOrEqual(DESK.width + 1);
    expect(bounds.height * scale).toBeLessThanOrEqual(DESK.height + 1);
  });
});

describe('scrolling the map', () => {
  const plan = planned(manyMessages(60));
  const sightAt = (top: number) => ({ ...DESK, left: 0, top });

  it('stays where it is when the picked message can be seen', () => {
    expect(scrollFor(plan, plan.scale, sightAt(0), 1)).toEqual({ left: 0, top: 0 });
  });

  it('goes to the start of the row of a message further down', () => {
    const { top } = scrollFor(plan, plan.scale, sightAt(0), 40);
    const starts = plan.layout.rows.map((bottom) => (bottom + 6 - plan.bounds.top) * plan.scale);
    expect(starts.some((start) => Math.abs(top - start) < 2)).toBe(true);
    expect(scrollFor(plan, plan.scale, sightAt(top), 40)).toEqual({ left: 0, top });
  });

  it('starts at the message itself when the map runs down the page', () => {
    const tall = planned(manyMessages(30), NARROW);
    const { top } = scrollFor(tall, tall.scale, { ...NARROW, left: 0, top: 0 }, 20);
    const stop = (tall.layout.messages[19].from[1] - tall.bounds.top) * tall.scale;
    expect(stop - top).toBeGreaterThan(10);
    expect(stop - top).toBeLessThan(60);
  });

  it('shows the message itself when its row is taller than the map', () => {
    const many = Array.from({ length: 30 }, (_, i) => `t-${i}`);
    const view = viewOf({
      entities: [SAMPLE.entities[0], ...many.map((id) => ({ ...SAMPLE.entities[2], id }))],
      relations: many.map((id) => ({ ...SAMPLE.relations[1], id: `r-${id}`, targetEntityId: id })),
    });
    const hub = planned(view);
    const { top } = scrollFor(hub, hub.scale, sightAt(0), 1);
    const stop = (hub.layout.messages[0].from[1] - hub.bounds.top) * hub.scale - top;
    expect(stop > 15 && stop < DESK.height - 15).toBe(true);
  });

  it('shows the picked message with all of its names after zooming', () => {
    const before = sightAt(scrollFor(plan, plan.scale, sightAt(0), 40).top);
    const scale = plan.scale * 1.25;
    const after = { ...DESK, ...zoomAround(plan, plan.scale, scale, before, 40) };
    for (const { x, half, y, nameY, metaY } of plan.layout.stations.filter(
      ({ number }) => number === 40,
    )) {
      expect((x - half - plan.bounds.left) * scale).toBeGreaterThanOrEqual(after.left);
      expect((x + half - plan.bounds.left) * scale).toBeLessThanOrEqual(after.left + after.width);
      expect((Math.min(y, nameY) - 16 - plan.bounds.top) * scale).toBeGreaterThanOrEqual(after.top);
      expect((Math.max(y, metaY) - plan.bounds.top) * scale).toBeLessThanOrEqual(
        after.top + after.height,
      );
    }
  });

  it('leaves little empty space under the last row', () => {
    const { top } = scrollFor(plan, plan.scale, sightAt(0), 60);
    const rest = plan.bounds.height * plan.scale - top;
    expect(rest).toBeGreaterThan(DESK.height * 0.8);
    expect(cutAt(plan, plan.scale, DESK, top)).toBe(Math.floor(rest));
  });

  it('cuts a tall map above a name, never through the letters, and leaves little of the room empty', () => {
    const cut = cutAt(plan, plan.scale, DESK, 0)!;
    expect(cut).toBeLessThanOrEqual(DESK.height);
    expect(cut).toBeGreaterThan(DESK.height * 0.8);
    for (const { nameY } of plan.layout.stations) {
      const [above, below] = [nameY - 12, nameY + 4].map((y) => (y - plan.bounds.top) * plan.scale);
      expect(cut > above && cut < below).toBe(false);
    }
  });

  it('cuts nothing when the whole map fits', () => {
    const whole = planned();
    expect(cutAt(whole, whole.scale, DESK, 0)).toBeUndefined();
  });
});
