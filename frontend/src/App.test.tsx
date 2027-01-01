import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import App from './App';

describe('App', () => {
  it('renders routes inside the configured app shell', async () => {
    window.history.pushState({}, '', '/import');

    render(<App />);

    expect(await screen.findByText('GrayTrace', undefined, { timeout: 12000 })).toBeInTheDocument();
    expect(screen.getAllByText('情报导入').length).toBeGreaterThanOrEqual(1);
  });

  it('opens the home page without the workbench shell', () => {
    window.history.pushState({}, '', '/');

    render(<App />);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('每条结论');
    expect(screen.queryByRole('navigation', { name: '核心工作流' })).toBeNull();
  });
});
