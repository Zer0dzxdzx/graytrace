import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import StickyNextCTA from './index';

describe('StickyNextCTA', () => {
  it('renders a single link without nesting a button', () => {
    const { container } = render(
      <MemoryRouter>
        <StickyNextCTA to="/dashboard" label="分析看板" color="#be123c" />
      </MemoryRouter>,
    );

    const link = screen.getByRole('link', { name: '下一步：分析看板' });
    expect(link).toHaveAttribute('href', '/dashboard');
    expect(screen.queryByRole('button')).toBeNull();
    expect(container.querySelector('a button')).toBeNull();
  });
});
