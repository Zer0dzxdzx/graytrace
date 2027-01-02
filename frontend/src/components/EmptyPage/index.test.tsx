import { expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import EmptyPage from './index';

it('says why it is empty and where to go', () => {
  render(
    <EmptyPage title="还没有案件" actions={<button type="button">去导入</button>}>
      分析一批材料，就会存成一个案件。
    </EmptyPage>,
    { wrapper: MemoryRouter },
  );
  expect(screen.getByRole('heading', { level: 1, name: '还没有案件' })).toBeInTheDocument();
  expect(screen.getByText(/^分析一批材料/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '去导入' })).toBeInTheDocument();
});
