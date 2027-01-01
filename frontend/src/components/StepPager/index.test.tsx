import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import StepPager from './index';

describe('StepPager', () => {
  it('renders the steps as plain links without nesting a button', () => {
    const { container } = render(
      <MemoryRouter>
        <StepPager prev={{ to: '/clean', label: '合规清洗' }} next={{ to: '/dashboard', label: '分析看板' }} />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: '上一步：合规清洗' })).toHaveAttribute('href', '/clean');
    expect(screen.getByRole('link', { name: '下一步：分析看板' })).toHaveAttribute('href', '/dashboard');
    expect(screen.queryByRole('button')).toBeNull();
    expect(container.querySelector('a button')).toBeNull();
  });
});
