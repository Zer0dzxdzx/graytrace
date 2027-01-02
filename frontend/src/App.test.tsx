import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import App from './App';

/** 新的 Chrome 里 scrollTo 返回 Promise */
const scrollTo = vi.fn(() => Promise.resolve());

beforeEach(() => vi.stubGlobal('scrollTo', scrollTo));

describe('App', () => {
  it('renders routes inside the configured app shell', async () => {
    window.history.pushState({}, '', '/import');

    render(<App />);

    expect(await screen.findByText('GrayTrace', undefined, { timeout: 12000 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '导入', current: 'step' })).toBeInTheDocument();
    expect(scrollTo).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('link', { name: '案件' }));
    expect(screen.getByRole('link', { name: '案件', current: 'page' })).toBeInTheDocument();
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });

  it('opens the home page without the workbench shell', () => {
    window.history.pushState({}, '', '/');

    render(<App />);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('每条结论');
    expect(screen.queryByRole('navigation', { name: '这个案件' })).toBeNull();
  });
});
