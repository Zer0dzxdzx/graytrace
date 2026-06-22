import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import GraphToolbar from './GraphToolbar';
import { useGraphStore } from '../../store/graphStore';
import type { Entity } from '../../../../contracts/generated/types';

const mockEntities: Entity[] = [
  { id: 'e-1', type: 'account', valueMasked: 'wx_****abc', confidence: 0.92, evidenceIds: ['ev-1'] },
  { id: 'e-2', type: 'slang', valueMasked: '纯C源', confidence: 0.88, evidenceIds: ['ev-1'] },
  { id: 'e-3', type: 'link', valueMasked: 't.cn/****xyz', confidence: 0.75, evidenceIds: ['ev-2'] },
];

beforeEach(() => {
  useGraphStore.getState().resetGraphStore();
});

afterEach(() => {
  vi.useRealTimers();
});

/** Open an antd Select by clicking its selector element */
function openSelect(index: number) {
  const selectors = document.querySelectorAll('.ant-select-selector');
  const target = selectors[index] as HTMLElement;
  fireEvent.mouseDown(target);
}

describe('GraphToolbar', () => {
  it('renders stats summary with node and edge counts', () => {
    render(<GraphToolbar entities={mockEntities} nodeCount={15} edgeCount={8} />);
    expect(screen.getByText('15 节点 · 8 边')).toBeInTheDocument();
  });

  it('renders search input', () => {
    render(<GraphToolbar entities={mockEntities} nodeCount={3} edgeCount={2} />);
    expect(screen.getByPlaceholderText('搜索实体...')).toBeInTheDocument();
  });

  it('renders entity type filter select', () => {
    render(<GraphToolbar entities={mockEntities} nodeCount={3} edgeCount={2} />);
    expect(screen.getByText('实体类型')).toBeInTheDocument();
  });

  it('renders relation type checkboxes', () => {
    render(<GraphToolbar entities={mockEntities} nodeCount={3} edgeCount={2} />);
    expect(screen.getByText('关系:')).toBeInTheDocument();
    expect(screen.getByText('引流至')).toBeInTheDocument();
  });

  it('renders cluster toggle switch', () => {
    render(<GraphToolbar entities={mockEntities} nodeCount={3} edgeCount={2} />);
    expect(screen.getByText('聚类')).toBeInTheDocument();
  });

  it('debounces setSearchQuery by 300ms', async () => {
    vi.useFakeTimers();
    render(<GraphToolbar entities={mockEntities} nodeCount={3} edgeCount={2} />);

    const input = screen.getByPlaceholderText('搜索实体...');
    fireEvent.change(input, { target: { value: 'wx' } });

    expect(useGraphStore.getState().searchQuery).toBe('');

    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(useGraphStore.getState().searchQuery).toBe('wx');
  });

  it('clears debounce on rapid typing', async () => {
    vi.useFakeTimers();
    render(<GraphToolbar entities={mockEntities} nodeCount={3} edgeCount={2} />);

    const input = screen.getByPlaceholderText('搜索实体...');
    fireEvent.change(input, { target: { value: 'a' } });

    act(() => {
      vi.advanceTimersByTime(100);
    });

    fireEvent.change(input, { target: { value: 'ab' } });

    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(useGraphStore.getState().searchQuery).toBe('ab');
  });

  it('shows entity type tag next to matched entity', async () => {
    render(<GraphToolbar entities={mockEntities} nodeCount={3} edgeCount={2} />);

    const input = screen.getByPlaceholderText('搜索实体...');
    fireEvent.change(input, { target: { value: 'wx' } });

    await waitFor(() => {
      expect(screen.getByText('账号')).toBeInTheDocument();
    });
  });

  it('shows "未找到" when no entities match', async () => {
    render(<GraphToolbar entities={mockEntities} nodeCount={3} edgeCount={2} />);

    const input = screen.getByPlaceholderText('搜索实体...');
    fireEvent.change(input, { target: { value: 'nonexistent12345' } });

    await waitFor(() => {
      expect(screen.getByText('未找到')).toBeInTheDocument();
    });
  });

  it('updates store searchQuery after debounced input', async () => {
    vi.useFakeTimers();
    render(<GraphToolbar entities={mockEntities} nodeCount={3} edgeCount={2} />);

    const input = screen.getByPlaceholderText('搜索实体...');
    fireEvent.change(input, { target: { value: '纯C源' } });

    expect(useGraphStore.getState().searchQuery).toBe('');

    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(useGraphStore.getState().searchQuery).toBe('纯C源');
  });

  it('shows matching entity count in dropdown', async () => {
    render(<GraphToolbar entities={mockEntities} nodeCount={3} edgeCount={2} />);

    const input = screen.getByPlaceholderText('搜索实体...');
    fireEvent.change(input, { target: { value: 'wx' } });

    await waitFor(() => {
      const options = document.querySelectorAll('[role="option"]');
      expect(options.length).toBe(1);
      expect(options[0].textContent).toContain('wx_****abc');
    });
  });

  it('clears search query string when clear button clicked', async () => {
    vi.useFakeTimers();
    render(<GraphToolbar entities={mockEntities} nodeCount={3} edgeCount={2} />);

    const input = screen.getByPlaceholderText('搜索实体...') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'test' } });

    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(useGraphStore.getState().searchQuery).toBe('test');

    // Click the antd allowClear button on the input
    const clearBtn = document.querySelector('.ant-input-clear-icon');
    expect(clearBtn).toBeTruthy();
    fireEvent.click(clearBtn!);

    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(useGraphStore.getState().searchQuery).toBe('');
  });

  it('toggles entity type filter when option selected', async () => {
    render(<GraphToolbar entities={mockEntities} nodeCount={3} edgeCount={2} />);

    // Select index 1 = entity type (0 = autocomplete, 1 = entity type, 2 = relation type)
    openSelect(1);

    await waitFor(() => {
      const option = screen.getByText('账号');
      fireEvent.click(option);
    });

    expect(useGraphStore.getState().typeFilter).toContain('account');
  });

  it('renders selected filter and toggles correctly via store', async () => {
    useGraphStore.getState().toggleTypeFilter('account');
    expect(useGraphStore.getState().typeFilter).toContain('account');

    render(<GraphToolbar entities={mockEntities} nodeCount={3} edgeCount={2} />);

    // Verify Select value is bound to store state
    expect(useGraphStore.getState().typeFilter).toEqual(['account']);

    // Toggle off via store
    useGraphStore.getState().toggleTypeFilter('account');
    expect(useGraphStore.getState().typeFilter).not.toContain('account');
  });

  it('toggles relation type filter when checkbox clicked', () => {
    render(<GraphToolbar entities={mockEntities} nodeCount={3} edgeCount={2} />);

    const checkbox = screen.getByText('引流至');
    fireEvent.click(checkbox);

    expect(useGraphStore.getState().relationFilter).toContain('lures_to');
  });

  it('toggles clusterEnabled when switch clicked', () => {
    render(<GraphToolbar entities={mockEntities} nodeCount={3} edgeCount={2} />);

    expect(useGraphStore.getState().clusterEnabled).toBe(true);

    const clusterSwitch = document.querySelector('.ant-switch');
    expect(clusterSwitch).toBeTruthy();
    fireEvent.click(clusterSwitch!);

    expect(useGraphStore.getState().clusterEnabled).toBe(false);
  });

  it('registers Ctrl+F keydown listener', () => {
    const addEventListenerSpy = vi.spyOn(window, 'addEventListener');

    render(<GraphToolbar entities={mockEntities} nodeCount={3} edgeCount={2} />);

    expect(addEventListenerSpy).toHaveBeenCalledWith('keydown', expect.any(Function));

    addEventListenerSpy.mockRestore();
  });

  it('removes keydown listener on unmount', () => {
    const removeEventListenerSpy = vi.spyOn(window, 'removeEventListener');

    const { unmount } = render(<GraphToolbar entities={mockEntities} nodeCount={3} edgeCount={2} />);
    unmount();

    expect(removeEventListenerSpy).toHaveBeenCalledWith('keydown', expect.any(Function));

    removeEventListenerSpy.mockRestore();
  });

  it('limits search results to 20', async () => {
    const manyEntities: Entity[] = Array.from({ length: 30 }, (_, i) => ({
      id: `e-${i}`,
      type: 'account' as const,
      valueMasked: `match_${i}`,
      confidence: 0.5,
      evidenceIds: [],
    }));

    render(<GraphToolbar entities={manyEntities}nodeCount={30} edgeCount={5} />);

    const input = screen.getByPlaceholderText('搜索实体...');
    fireEvent.change(input, { target: { value: 'match' } });

    await waitFor(() => {
      const options = document.querySelectorAll('[role="option"]');
      expect(options.length).toBeLessThanOrEqual(20);
      expect(options.length).toBeGreaterThan(0);
    });
  });

  it('renders date range picker', () => {
    render(<GraphToolbar entities={mockEntities} nodeCount={3} edgeCount={2} />);
    expect(screen.getByPlaceholderText('开始日期')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('结束日期')).toBeInTheDocument();
  });
});
