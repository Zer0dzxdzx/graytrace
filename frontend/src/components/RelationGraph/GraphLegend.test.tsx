import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SAMPLE } from './fixtures';
import GraphLegend from './GraphLegend';
import { buildModel } from './model';

const items = () => screen.getAllByRole('listitem').map((item) => item.textContent);

describe('GraphLegend', () => {
  it('names every relation type that is on the map', () => {
    const types = ['lures_to', 'transacts_via', 'on_platform', 'uses_tool', 'same_operator'] as const;
    const relations = types.map((relationType, i) => ({ ...SAMPLE.relations[0], id: `r-${i}`, relationType }));
    render(<GraphLegend model={buildModel({ ...SAMPLE, relations })} />);
    expect(items()).toEqual(expect.arrayContaining(['引流至', '交易途径', '所在平台', '使用工具', '同主体']));
  });

  it('leaves out what is not on the map', () => {
    render(<GraphLegend model={buildModel({ ...SAMPLE, riskFindings: [], relations: [SAMPLE.relations[1]] })} />);
    expect(items()).toEqual(['选中的出处', '使用工具']);
  });

  it('explains the red ring and the long stop, each with its own swatch', () => {
    render(<GraphLegend model={buildModel(SAMPLE)} />);
    expect(items()).toEqual(['选中的出处', '引流至', '使用工具', '高危', '出自多条材料']);
    for (const item of screen.getAllByRole('listitem')) expect(item.querySelector('i, svg')).not.toBeNull();
  });
});
