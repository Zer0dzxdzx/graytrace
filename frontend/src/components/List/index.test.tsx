import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import List, { type ListItem } from './index';

const items: ListItem[] = Array.from({ length: 6 }, (_, i) => ({ key: `k${i}`, title: `结论 ${i + 1}`, note: `材料 ${i + 1}`, value: '80%' }));

describe('List', () => {
  it('reports the picked row and marks it as pressed', () => {
    const onPick = vi.fn();
    render(<List items={items} label="6 条风险结论" pickedKey="k2" onPick={onPick} />);

    expect(screen.getByRole('list', { name: '6 条风险结论' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /结论 3/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /结论 1/ })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: /结论 1/ }));
    expect(onPick).toHaveBeenCalledWith('k0');
  });

  it('folds long lists and unfolds on request', () => {
    render(<List items={items} label="结论" onPick={() => undefined} limit={3} />);

    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: '显示全部 6 条' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(6);
  });

  it('never hides the picked row, nor a single leftover row', () => {
    const { rerender } = render(<List items={items} label="结论" pickedKey="k5" onPick={() => undefined} limit={3} />);
    expect(screen.getByRole('button', { name: /结论 6/ })).toBeInTheDocument();

    rerender(<List items={items} label="结论" onPick={() => undefined} limit={5} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(6);
  });

  it('says so when there is nothing to list', () => {
    render(<List items={[]} label="高危实体" onPick={() => undefined} empty="没有高危实体" />);
    expect(screen.getByText('没有高危实体')).toBeInTheDocument();
    expect(screen.queryByRole('list')).toBeNull();
  });
});
