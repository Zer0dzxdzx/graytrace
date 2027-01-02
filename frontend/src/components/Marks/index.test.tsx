import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { RELATION_META, relationMeta, relationStrokes } from '../../constants/colors';
import { entityTypeLabel } from '../../constants/entities';
import { RelationSwatch } from './index';
import { routePath } from './route';

describe('RelationSwatch', () => {
  it('gives every relation type its own line, so colour is never the only cue', () => {
    const looks = Object.keys(RELATION_META).map((type) =>
      JSON.stringify(relationStrokes(type, 12)),
    );
    expect(new Set(looks).size).toBe(looks.length);
  });

  it('still draws and names types the front end does not know', () => {
    const { container } = render(<RelationSwatch type="new_relation" />);
    expect(container.querySelectorAll('path')).toHaveLength(1);
    expect(relationMeta('new_relation').label).toBe('new_relation');
    expect(entityTypeLabel('new_entity')).toBe('new_entity');
  });
});

describe('routePath', () => {
  it('rounds the bends and keeps both ends', () => {
    const path = routePath(
      [
        [0, 0],
        [50, 0],
        [80, 30],
      ],
      20,
    );
    expect(path).toMatch(/^M0,0L/);
    expect(path).toContain('A20');
    expect(path).toMatch(/L80,30$/);
  });

  it('does not produce NaN for repeated, straight or too few points', () => {
    expect(
      routePath([
        [0, 0],
        [0, 0],
        [40, 0],
        [80, 0],
      ]),
    ).not.toContain('NaN');
    expect(routePath([[5, 5]])).toBe('M5,5');
  });
});
