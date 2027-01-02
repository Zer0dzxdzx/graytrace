import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import LoadErrorBoundary from './index';

function Broken(): never {
  throw new Error('Failed to fetch dynamically imported module');
}

describe('LoadErrorBoundary', () => {
  afterEach(() => vi.restoreAllMocks());

  it('offers a retry and a way home instead of a blank page', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <LoadErrorBoundary>
        <Broken />
      </LoadErrorBoundary>,
    );

    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '回首页' })).toHaveAttribute('href', '/');
  });

  it('renders its children when nothing fails', () => {
    render(
      <LoadErrorBoundary>
        <p>工作台</p>
      </LoadErrorBoundary>,
    );
    expect(screen.getByText('工作台')).toBeInTheDocument();
  });
});
