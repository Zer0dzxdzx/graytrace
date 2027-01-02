import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SAMPLE, viewOf } from './fixtures';
import MapLegend from './MapLegend';

const items = () => screen.getAllByRole('listitem').map((item) => item.textContent);

describe('MapLegend', () => {
  it('names every relation type that is on the map', () => {
    const types = [
      'lures_to',
      'transacts_via',
      'on_platform',
      'uses_tool',
      'same_operator',
    ] as const;
    const relations = types.map((relationType, i) => ({
      ...SAMPLE.relations[0],
      id: `r-${i}`,
      relationType,
    }));
    render(<MapLegend view={viewOf({ relations })} picked={null} onPick={vi.fn()} />);
    expect(items()).toEqual(
      expect.arrayContaining(['引流至', '交易途径', '所在平台', '使用工具', '同主体']),
    );
  });

  it('leaves out what is not on the map', () => {
    render(
      <MapLegend
        view={viewOf({ riskFindings: [], relations: [SAMPLE.relations[1]] })}
        picked={null}
        onPick={vi.fn()}
      />,
    );
    expect(items()).toEqual(['选中的出处', '使用工具']);
  });

  it('explains the red ring and the long stop, each with its own swatch', () => {
    render(<MapLegend view={viewOf()} picked={null} onPick={vi.fn()} />);
    expect(items()).toEqual(['选中的出处', '高危', '出现在多条', '引流至', '使用工具']);
    for (const item of screen.getAllByRole('listitem'))
      expect(item.querySelector('i, svg')).not.toBeNull();
  });

  it('filters by an entry, says which one is on, and lets go of it on a second click', () => {
    const onPick = vi.fn();
    const { rerender } = render(<MapLegend view={viewOf()} picked={null} onPick={onPick} />);
    fireEvent.click(screen.getByRole('button', { name: '使用工具' }));
    expect(onPick).toHaveBeenLastCalledWith('relation:uses_tool');
    rerender(<MapLegend view={viewOf()} picked="relation:uses_tool" onPick={onPick} />);
    expect(screen.getByRole('button', { pressed: true })).toHaveTextContent('使用工具');
    fireEvent.click(screen.getByRole('button', { name: '使用工具' }));
    expect(onPick).toHaveBeenLastCalledWith(null);
  });
});
