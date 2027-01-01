import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Entity } from '../../../../contracts/generated/types';
import { useGraphStore } from '../../store/graphStore';
import { SAMPLE } from './fixtures';
import GraphToolbar, { GraphFilter } from './GraphToolbar';
import { buildModel } from './model';

const store = () => useGraphStore.getState();
const onPick = vi.fn();

function renderToolbar(entities: Entity[] = SAMPLE.entities) {
  return render(<GraphToolbar model={buildModel({ ...SAMPLE, entities })} onPick={onPick} filterOpen={false} onToggleFilter={() => {}} />);
}
const TIMES = ['2025-01-02T12:00:00Z', '2025-01-02T12:05:00Z', '2025-01-03T12:00:00Z'];
const renderFilter = () => render(<GraphFilter model={buildModel({ ...SAMPLE, messageTimes: TIMES })} />);
const search = () => screen.getByPlaceholderText<HTMLInputElement>('搜索实体...');
const type = (value: string) => fireEvent.change(search(), { target: { value } });
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

beforeEach(() => {
  store().resetGraphStore();
  onPick.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('GraphToolbar', () => {
  it('renders a named search input', () => {
    renderToolbar();
    expect(search()).toHaveAccessibleName('搜索实体');
  });

  it('opens and closes the filters with a button that says its state', () => {
    const onToggleFilter = vi.fn();
    render(<GraphToolbar model={buildModel(SAMPLE)} onPick={onPick} filterOpen onToggleFilter={onToggleFilter} />);
    const button = screen.getByRole('button', { name: '筛选' });
    expect(button).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(button);
    expect(onToggleFilter).toHaveBeenCalledTimes(1);
  });

  it('counts the filters in use on the button', () => {
    renderToolbar();
    act(() => {
      store().toggleTypeFilter('account');
      store().toggleRelationFilter('lures_to');
    });
    expect(screen.getByRole('button', { name: '筛选 2' })).toBeInTheDocument();
  });

  it('debounces setSearchQuery by 300ms', () => {
    vi.useFakeTimers();
    renderToolbar();
    type('wx');
    wait(299);
    expect(store().searchQuery).toBe('');
    wait(1);
    expect(store().searchQuery).toBe('wx');
  });

  it('clears debounce on rapid typing', () => {
    vi.useFakeTimers();
    renderToolbar();
    type('a');
    wait(200);
    type('ab');
    wait(200);
    expect(store().searchQuery).toBe('');
    wait(100);
    expect(store().searchQuery).toBe('ab');
  });

  it('does not search after it is gone', () => {
    vi.useFakeTimers();
    const { unmount } = renderToolbar();
    type('纯C源');
    unmount();
    wait(300);
    expect(store().searchQuery).toBe('');
  });

  it('shows the entity type next to a match', async () => {
    renderToolbar();
    type('wx');
    expect(await screen.findByText('账号')).toBeInTheDocument();
  });

  it('shows "未找到" when no entities match', async () => {
    renderToolbar();
    type('nonexistent12345');
    expect(await screen.findByText('未找到')).toBeInTheDocument();
  });

  it('lists only the matching entities', async () => {
    renderToolbar();
    type('WX');
    await waitFor(() => {
      const options = document.querySelectorAll('.ant-select-item-option');
      expect(Array.from(options).map((option) => option.textContent)).toEqual(['wx_****abc账号']);
    });
  });

  it('limits search results to 20', async () => {
    renderToolbar(Array.from({ length: 30 }, (_, i) => ({ ...SAMPLE.entities[0], id: `m-${i}`, valueMasked: `match_${i}` })));
    type('match');
    await waitFor(() => {
      const options = document.querySelectorAll('.ant-select-item-option');
      expect(options.length).toBeGreaterThan(0);
      expect(options.length).toBeLessThanOrEqual(20);
    });
  });

  it('picks a result, then empties the search so the whole map is back', async () => {
    renderToolbar();
    type('wx');
    fireEvent.click(await screen.findByText('账号'));
    expect(onPick).toHaveBeenCalledWith('e-1');
    expect(search().value).toBe('');
    expect(store().searchQuery).toBe('');
  });

  it('clears search query when clear button clicked', () => {
    vi.useFakeTimers();
    renderToolbar();
    type('test');
    wait(300);
    expect(store().searchQuery).toBe('test');
    fireEvent.click(document.querySelector('.ant-input-clear-icon')!);
    wait(300);
    expect(store().searchQuery).toBe('');
  });

  it('empties the input when the filters are cleared elsewhere', () => {
    vi.useFakeTimers();
    renderToolbar();
    type('wx');
    wait(300);
    act(() => store().clearFilters());
    expect(search().value).toBe('');
  });

  it('focuses the search on Ctrl+F, but not while typing somewhere else', () => {
    renderToolbar();
    render(<input aria-label="别的输入框" />);
    const other = screen.getByLabelText('别的输入框');
    other.focus();
    fireEvent.keyDown(other, { key: 'f', ctrlKey: true });
    expect(other).toHaveFocus();
    other.blur();
    fireEvent.keyDown(document.body, { key: 'f', ctrlKey: true });
    expect(search()).toHaveFocus();
  });

  it('gives Ctrl+F back to the browser on unmount', () => {
    renderToolbar().unmount();
    // fireEvent 返回 false 表示有人拦下了这个键
    expect(fireEvent.keyDown(document.body, { key: 'f', ctrlKey: true })).toBe(true);
  });
});

describe('GraphFilter', () => {
  it('offers the entity types of this result with their counts', () => {
    renderFilter();
    expect(screen.getByRole('group', { name: '实体类型' })).toHaveTextContent('账号 1群组 1工具 1黑话 1联系方式 1');
  });

  it('offers the relation types of this result with their counts', () => {
    renderFilter();
    const group = screen.getByRole('group', { name: '关系类型' });
    expect(group).toHaveTextContent(/引流至\s*2/);
    expect(group).toHaveTextContent(/使用工具\s*1/);
    expect(group).not.toHaveTextContent('交易途径');
  });

  it('toggles the entity type filter', () => {
    renderFilter();
    const box = screen.getByRole('checkbox', { name: /账号/ });
    fireEvent.click(box);
    expect(store().typeFilter).toEqual(['account']);
    expect(box).toBeChecked();
    fireEvent.click(box);
    expect(store().typeFilter).toEqual([]);
  });

  it('shows a filter that was set before', () => {
    store().toggleTypeFilter('account');
    renderFilter();
    expect(screen.getByRole('checkbox', { name: /账号/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /黑话/ })).not.toBeChecked();
  });

  it('toggles the relation type filter', () => {
    renderFilter();
    fireEvent.click(screen.getByRole('checkbox', { name: /引流至/ }));
    expect(store().relationFilter).toEqual(['lures_to']);
  });

  it('includes the whole of both days, and either day can be left open', () => {
    renderFilter();
    fireEvent.change(screen.getByLabelText('开始日期'), { target: { value: '2025-01-02' } });
    expect(store().timeRange).toEqual([new Date('2025-01-02T00:00:00').toISOString(), '']);
    fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: '2025-01-03' } });
    expect(store().timeRange).toEqual([new Date('2025-01-02T00:00:00').toISOString(), new Date('2025-01-03T23:59:59.999').toISOString()]);
    expect(screen.getByLabelText('开始日期')).toHaveValue('2025-01-02');
    fireEvent.change(screen.getByLabelText('开始日期'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('结束日期'), { target: { value: '' } });
    expect(store().timeRange).toBeNull();
  });

  it('says which days the messages cover, and leaves the dates out when the times are unknown', () => {
    const { unmount } = renderFilter();
    expect(screen.getByRole('group', { name: '消息时间' })).toHaveTextContent('这批消息从 2025-01-02 到 2025-01-03');
    expect(screen.getByLabelText('开始日期')).toHaveAttribute('min', '2025-01-02');
    unmount();
    render(<GraphFilter model={buildModel(SAMPLE)} />);
    expect(screen.queryByRole('group', { name: '消息时间' })).toBeNull();
  });
});
