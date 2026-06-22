import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import App from './App';

describe('App', () => {
  it('renders routes inside the configured app shell', () => {
    window.history.pushState({}, '', '/import');

    render(<App />);

    expect(screen.getByText('GrayTrace')).toBeInTheDocument();
    expect(screen.getAllByText('情报导入').length).toBeGreaterThanOrEqual(1);
  });
});
