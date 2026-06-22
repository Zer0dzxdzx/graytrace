import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AppLayout from './index';

describe('AppLayout', () => {
  it('renders navigation items', () => {
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppLayout />
      </MemoryRouter>,
    );

    expect(screen.getByText('情报导入')).toBeInTheDocument();
    expect(screen.getByText('研判报告')).toBeInTheDocument();
    expect(screen.getByText('分析看板')).toBeInTheDocument();
  });

  it('disables report navigation before a report exists', () => {
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppLayout />
      </MemoryRouter>,
    );

    expect(screen.getByRole('button', { name: /研判报告/ })).toBeDisabled();
  });

  it('highlights the active route nav tab', () => {
    render(
      <MemoryRouter initialEntries={['/import']}>
        <AppLayout />
      </MemoryRouter>,
    );

    const importItem = screen.getByRole('button', { name: /情报导入/ });
    expect(importItem).toHaveClass('app-header__tab--active');
    expect(importItem).toHaveAttribute('aria-current', 'page');
  });

  it('renders header brand and status indicator', () => {
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppLayout />
      </MemoryRouter>,
    );

    expect(screen.getByRole('img', { name: 'GrayTrace 图标' })).toBeInTheDocument();
    expect(screen.getByText('GrayTrace')).toBeInTheDocument();
    expect(screen.getByText('黑灰产情报 Agent')).toBeInTheDocument();
    expect(screen.getByText(/系统就绪/)).toBeInTheDocument();
  });

  it('uses the premium app surface for routed content', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppLayout />
      </MemoryRouter>,
    );

    expect(container.querySelector('.p2i-premium-surface')).toBeInTheDocument();
    expect(container.querySelector('.workspace-panel')).toBeInTheDocument();
  });
});
