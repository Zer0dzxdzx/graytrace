import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import KpiCard from './index';

describe('KpiCard', () => {
  it('renders title as secondary text', () => {
    render(<KpiCard title="总情报数" value={141} />);
    const title = screen.getByText('总情报数');
    expect(title).toBeInTheDocument();
    expect(title).toHaveClass('ant-typography-secondary');
  });

  it('renders value as title level 2', () => {
    render(<KpiCard title="总情报数" value={141} />);
    const value = screen.getByText('141');
    expect(value).toBeInTheDocument();
    expect(value.tagName).toBe('H2');
  });

  it('renders subtitle when provided', () => {
    render(<KpiCard title="风险情报" value={12} subtitle="较昨日 +2" />);
    expect(screen.getByText('较昨日 +2')).toBeInTheDocument();
  });

  it('does not render subtitle when not provided', () => {
    render(<KpiCard title="风险情报" value={12} />);
    const subtitle = document.querySelector('.kpi-subtitle');
    expect(subtitle).toBeNull();
  });

  it('applies kpi-card class for default variant', () => {
    const { container } = render(<KpiCard title="默认" value={0} />);
    expect(container.firstChild).toHaveClass('kpi-card');
    expect(container.firstChild).toHaveClass('p2i-premium-card');
  });

  it('applies kpi-card--warning class and warning styles for warning variant', () => {
    const { container } = render(<KpiCard title="高风险" value={5} variant="warning" />);
    const card = container.firstChild as HTMLElement;
    expect(card).toHaveClass('kpi-card--warning');
    expect(card).toHaveClass('p2i-premium-card');
    expect(card).toHaveClass('p2i-risk-accent');
    expect(card.style.borderLeft).toBe('4px solid var(--color-kpi-warning-border)');
  });

  it('applies pulse class to value in warning variant', () => {
    render(<KpiCard title="高风险" value={5} variant="warning" />);
    const value = screen.getByText('5');
    const valueWrapper = value.closest('.kpi-value--pulse');
    expect(valueWrapper).not.toBeNull();
  });

  it('renders children in chart slot', () => {
    render(
      <KpiCard title="趋势" value={42}>
        <div data-testid="chart">chart here</div>
      </KpiCard>,
    );
    expect(screen.getByTestId('chart')).toBeInTheDocument();
  });

  it('renders numeric value as string', () => {
    render(<KpiCard title="数量" value={99} />);
    expect(screen.getByText('99')).toBeInTheDocument();
  });
});
