import { describe, expect, it } from 'vitest';
import { viewOf } from './fixtures';
import { matchMap, type LegendPick } from './match';

function found(query: string, pick: LegendPick | null = null, view = viewOf()) {
  const match = matchMap(view, query, pick);
  return (
    match && {
      entities: [...match.entities].sort(),
      relations: [...match.relations].sort(),
      messages: [...match.messages].sort(),
    }
  );
}

describe('matchMap', () => {
  it('is null while nothing is asked for', () => {
    expect(found('')).toBeNull();
    expect(found('   ')).toBeNull();
  });

  it('finds by name in any case, with the lines and the messages it belongs to', () => {
    expect(found(' WX_ ')).toEqual({ entities: ['e-1'], relations: ['r-1', 'r-2'], messages: [1] });
    expect(found('福利')).toEqual({
      entities: ['e-2'],
      relations: ['r-1', 'r-3'],
      messages: [1, 3],
    });
  });

  it('finds by type, and an entity that has no line', () => {
    expect(found('黑话')).toEqual({ entities: ['e-4'], relations: [], messages: [2] });
  });

  it('is empty, not null, when nothing matches', () => {
    expect(found('没有的')).toEqual({ entities: [], relations: [], messages: [] });
  });

  it('keeps only one kind of relation with both of its ends', () => {
    expect(found('', 'relation:uses_tool')).toEqual({
      entities: ['e-1', 'e-3'],
      relations: ['r-2'],
      messages: [1],
    });
  });

  it('keeps what was seen in more than one message', () => {
    expect(found('', 'shared')).toEqual({
      entities: ['e-2'],
      relations: ['r-1', 'r-3'],
      messages: [1, 3],
    });
  });

  it('keeps high risk, but not other messages that only share a word with it', () => {
    expect(found('', 'high')).toEqual({
      entities: ['e-1', 'e-2', 'e-3'],
      relations: ['r-1', 'r-2', 'r-3'],
      messages: [1],
    });
  });

  it('no longer counts a high risk that was judged a false alarm', () => {
    const view = viewOf({}, [
      { targetType: 'message', targetId: 'ci-1', decision: 'rejected', reason: 'normal' },
    ]);
    expect(found('', 'high', view)).toEqual({ entities: [], relations: [], messages: [] });
  });

  it('puts the search and the legend together', () => {
    expect(found('福利', 'high')?.entities).toEqual(['e-2']);
    expect(found('群控', 'relation:lures_to')?.entities).toEqual([]);
  });
});
