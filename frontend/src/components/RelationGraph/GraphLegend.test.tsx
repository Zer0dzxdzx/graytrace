import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import GraphLegend from './GraphLegend';

describe('GraphLegend', () => {
  it('renders entity type section with all type labels', () => {
    render(<GraphLegend />);

    expect(screen.getByText('实体类型')).toBeInTheDocument();
    expect(screen.getByText('账号')).toBeInTheDocument();
    expect(screen.getByText('群组')).toBeInTheDocument();
    expect(screen.getByText('链接')).toBeInTheDocument();
    expect(screen.getByText('平台')).toBeInTheDocument();
    expect(screen.getByText('工具')).toBeInTheDocument();
    expect(screen.getByText('金额')).toBeInTheDocument();
    expect(screen.getByText('黑话')).toBeInTheDocument();
    expect(screen.getByText('联系方式')).toBeInTheDocument();
  });

  it('renders relation type section with all relation labels', () => {
    render(<GraphLegend />);

    expect(screen.getByText('关系类型')).toBeInTheDocument();
    expect(screen.getByText('引流至')).toBeInTheDocument();
    expect(screen.getByText('交易途径')).toBeInTheDocument();
    expect(screen.getByText('所在平台')).toBeInTheDocument();
    expect(screen.getByText('使用工具')).toBeInTheDocument();
    expect(screen.getByText('同主体')).toBeInTheDocument();
  });

  it('renders shape icons for each entity type', () => {
    const { container } = render(<GraphLegend />);

    // Each entity type has an SVG shape icon
    const svgs = container.querySelectorAll('svg');
    // 8 entity shape icons + 5 relation line icons = 13
    expect(svgs.length).toBeGreaterThanOrEqual(13);
  });
});
