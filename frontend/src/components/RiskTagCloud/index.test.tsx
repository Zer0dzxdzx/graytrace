import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import RiskTagCloud from './index';
import type { TagCloudTag } from './index';

const tags: TagCloudTag[] = [
  { label: '刷量欺诈', weight: 8, color: '#ff4d4f' },
  { label: '账号被盗', weight: 5, color: '#fa8c16' },
  { label: '钓鱼链接', weight: 3, color: '#1677ff' },
];

describe('RiskTagCloud', () => {
  it('renders all tags', () => {
    render(<RiskTagCloud tags={tags} />);
    expect(screen.getByText('刷量欺诈')).toBeInTheDocument();
    expect(screen.getByText('账号被盗')).toBeInTheDocument();
    expect(screen.getByText('钓鱼链接')).toBeInTheDocument();
  });

  it('renders nothing when tags array empty', () => {
    const { container } = render(<RiskTagCloud tags={[]} />);
    expect(container.firstChild).toBeEmptyDOMElement();
  });

  it('applies font-size based on weight (12 + weight * 2)', () => {
    render(<RiskTagCloud tags={tags} />);
    const highWeight = screen.getByText('刷量欺诈');
    const lowWeight = screen.getByText('钓鱼链接');
    // weight 8 → 28px, weight 3 → 18px
    expect(highWeight.style.fontSize).toBe('28px');
    expect(lowWeight.style.fontSize).toBe('18px');
  });

  it('applies text color from tag.color', () => {
    render(<RiskTagCloud tags={tags} />);
    const tag = screen.getByText('刷量欺诈');
    expect(tag.style.color).toBe('rgb(255, 77, 79)');
  });

  it('applies background color with transparency', () => {
    render(<RiskTagCloud tags={tags} />);
    const tag = screen.getByText('刷量欺诈');
    // #ff4d4f at 10% → rgba(255, 77, 79, 0.1)
    expect(tag.style.backgroundColor).toBe('rgba(255, 77, 79, 0.1)');
  });

  it('applies tag-cloud-item class to each tag', () => {
    render(<RiskTagCloud tags={tags} />);
    const tag = screen.getByText('刷量欺诈');
    expect(tag).toHaveClass('tag-cloud-item');
  });

  it('container has tag-cloud class', () => {
    const { container } = render(<RiskTagCloud tags={tags} />);
    expect(container.firstChild).toHaveClass('tag-cloud');
  });

  it('assigns stable rotation based on label', () => {
    const { rerender } = render(<RiskTagCloud tags={tags} />);
    const first = screen.getByText('刷量欺诈');
    const rotation1 = first.style.transform;

    // re-render with same tags — rotation must be identical
    rerender(<RiskTagCloud tags={tags} />);
    const second = screen.getByText('刷量欺诈');
    const rotation2 = second.style.transform;

    expect(rotation1).toBe(rotation2);
    // rotation should be a small angle
    expect(rotation1).toMatch(/rotate\(-?\d+(\.\d+)?deg\)/);
  });
});
