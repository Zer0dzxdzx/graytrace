import { expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import Toast from '../Toast';
import Zone from './index';

it('is named by its title and puts list, toast and buttons in that order', () => {
  render(
    <Zone
      title="5 条风险"
      top={<p>筛选</p>}
      toast={<Toast text="材料 3 已确认风险" />}
      foot={<button type="button">结案</button>}
    >
      <ol>
        <li>一行</li>
      </ol>
    </Zone>,
  );
  const zone = screen.getByRole('complementary', { name: '5 条风险' });
  expect(zone.textContent).toBe('5 条风险筛选一行材料 3 已确认风险结案');
  expect(screen.getByText('一行').closest('.ui-rows')).not.toBeNull();
  expect(screen.getByRole('button').closest('.ui-foot')).not.toBeNull();
});

it('leaves out the parts it was not given', () => {
  const { container } = render(<Zone title="处理记录" />);
  expect(container.querySelector('.ui-zone')!.children).toHaveLength(1);
});
