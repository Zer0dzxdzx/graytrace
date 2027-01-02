import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import Segmented from './index';

it('shows which one is chosen and reports the other', () => {
  const choose = vi.fn();
  render(
    <Segmented
      label="怎么看"
      options={[
        { value: 'map', label: '地图' },
        { value: 'list', label: '列表' },
      ]}
      value="map"
      onChange={choose}
    />,
  );
  expect(screen.getByRole('group', { name: '怎么看' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '地图', pressed: true })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '列表', pressed: false }));
  expect(choose).toHaveBeenCalledWith('list');
});
