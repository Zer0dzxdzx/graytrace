import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Confidence, QcMark, RelationTag, RiskLevelTag } from './index';
import { routePath } from './route';
import { RELATION_META, relationMeta, relationStrokes } from '../../constants/colors';
import { entityTypeLabel } from '../../constants/entities';

describe('Marks', () => {
  it('writes the risk level in words, and says so when there is none', () => {
    render(<><RiskLevelTag level="high" /><RiskLevelTag level="medium" /><RiskLevelTag level={null} /></>);
    expect(screen.getByText('高危')).toHaveClass('wb-risk--high');
    expect(screen.getByText('中危')).not.toHaveClass('wb-risk--high');
    expect(screen.getByText('未评级')).toBeInTheDocument();
  });

  it('gives every relation type its own line, so colour is never the only cue', () => {
    const looks = Object.keys(RELATION_META).map((type) => JSON.stringify(relationStrokes(type, 12)));
    expect(new Set(looks).size).toBe(looks.length);
  });

  it('still draws and names types the front end does not know', () => {
    render(<RelationTag type="new_relation">2</RelationTag>);
    expect(screen.getByText(/new_relation/)).toHaveTextContent('new_relation 2');
    expect(relationMeta('new_relation').layers).toHaveLength(1);
    expect(entityTypeLabel('new_entity')).toBe('new_entity');
  });

  it('rounds confidence and survives a missing number', () => {
    render(<><Confidence value={0.846} /><Confidence value={NaN} /></>);
    expect(screen.getByText('85%')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
  });
});

describe('QcMark', () => {
  it('is drawn in front of the user only when asked, and looks the same afterwards', () => {
    for (const passed of [true, false]) {
      const still = render(<QcMark passed={passed} />).container;
      const drawn = render(<QcMark passed={passed} draw />).container;
      expect(still.querySelectorAll('.wb-draw')).toHaveLength(0);
      expect(drawn.querySelectorAll('.wb-draw').length).toBeGreaterThan(0);
      expect(drawn.querySelectorAll('path, circle:not(.wb-wait)')).toHaveLength(still.querySelectorAll('path, circle').length);
    }
  });

  it('shows a waiting station only while the line is on its way to one', () => {
    const waiting = (props: { passed: boolean; draw?: boolean }) => render(<QcMark {...props} />).container.querySelectorAll('.wb-wait').length;
    expect([waiting({ passed: true, draw: true }), waiting({ passed: true }), waiting({ passed: false, draw: true })]).toEqual([1, 0, 0]);
  });
});

describe('routePath', () => {
  it('rounds the bends and keeps both ends', () => {
    const path = routePath([[0, 0], [50, 0], [80, 30]], 20);
    expect(path).toMatch(/^M0,0L/);
    expect(path).toContain('A20');
    expect(path).toMatch(/L80,30$/);
  });

  it('does not produce NaN for repeated, straight or too few points', () => {
    expect(routePath([[0, 0], [0, 0], [40, 0], [80, 0]])).not.toContain('NaN');
    expect(routePath([[5, 5]])).toBe('M5,5');
  });
});
