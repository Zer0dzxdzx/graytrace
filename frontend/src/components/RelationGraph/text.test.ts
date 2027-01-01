import { describe, expect, it } from 'vitest';
import { fitText, nameRooms, textWidth } from './text';

const CELL = 116;
const at = (key: string, x: number, name: string, y = 0) => ({ key, x, y, name, width: textWidth(name, 16) });
const shown = (names: Array<ReturnType<typeof at>>, mapWidth = 1000) => {
  const rooms = nameRooms(names, CELL, mapWidth);
  return names.map(({ key, name }) => fitText(name, 16, rooms.get(key)!));
};

describe('nameRooms', () => {
  it('shows a long account in full when its neighbours are short', () => {
    expect(shown([at('a', 100, '内部学习群'), at('b', 237, 'wx_****teach31'), at('c', 374, '群内')])).toEqual(['内部学习群', 'wx_****teach31', '群内']);
  });

  it('never lets two long neighbours touch', () => {
    const long = '一个特别长的群名称放不进一格';
    const names = [at('a', 100, long), at('b', 220, long), at('c', 340, long)];
    const rooms = nameRooms(names, CELL, 1000);
    names.slice(1).forEach((name, i) => {
      expect(rooms.get(name.key)! / 2 + rooms.get(names[i].key)! / 2).toBeLessThanOrEqual(name.x - names[i].x);
    });
    expect(shown(names).every((text) => text.endsWith('…'))).toBe(true);
  });

  it('keeps clear of the edge of the map and of names in the same row only', () => {
    const rooms = nameRooms([at('a', 60, 'wx_****teach31'), at('b', 160, '内部学习群', 100)], CELL, 1000);
    expect(rooms.get('a')).toBe(120);
  });
});
