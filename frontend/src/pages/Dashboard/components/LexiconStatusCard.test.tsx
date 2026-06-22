import { beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import LexiconStatusCard from './LexiconStatusCard';
import { getLexiconStats } from '../../../api/lexicon';

vi.mock('../../../api/lexicon', () => ({
  getLexiconStats: vi.fn(),
  getLexiconPending: vi.fn(),
}));

describe('LexiconStatusCard', () => {
  beforeEach(() => {
    vi.mocked(getLexiconStats).mockReset();
  });

  it('renders stats on success', async () => {
    vi.mocked(getLexiconStats).mockResolvedValue({
      mainLexiconSize: 38,
      pendingCount: 5,
      lexiconVersion: 'v0.1',
    });

    const { rerender } = render(<LexiconStatusCard onOpenDrawer={vi.fn()} refreshKey={0} />);

    await waitFor(() => {
      expect(screen.getByText('主词库')).toBeInTheDocument();
    });

    expect(screen.getByText('候选区')).toBeInTheDocument();
    expect(screen.getByText('版本')).toBeInTheDocument();
    expect(screen.getByText('38 条')).toBeInTheDocument();
    expect(screen.getByText('5 条待审')).toBeInTheDocument();
    expect(screen.getByText('v0.1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '审核候选词' })).toBeInTheDocument();

    vi.mocked(getLexiconStats).mockResolvedValueOnce({
      mainLexiconSize: 39,
      pendingCount: 4,
      lexiconVersion: 'v0.2',
    });
    rerender(<LexiconStatusCard onOpenDrawer={vi.fn()} refreshKey={1} />);

    await waitFor(() => {
      expect(screen.getByText('39 条')).toBeInTheDocument();
    });
    expect(screen.getByText('4 条待审')).toBeInTheDocument();
    expect(screen.getByText('v0.2')).toBeInTheDocument();
  });

  it('shows a real-data warning on error while keeping drawer reachable', async () => {
    vi.mocked(getLexiconStats).mockRejectedValue(new Error('fail'));
    const onOpenDrawer = vi.fn();

    render(<LexiconStatusCard onOpenDrawer={onOpenDrawer} refreshKey={0} />);

    await waitFor(() => {
      expect(screen.getByText('词库状态暂不可用')).toBeInTheDocument();
    });
    expect(screen.getByText('请确认后端服务可用后再查看候选区。')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: '查看候选词审核说明' }),
    );
    expect(onOpenDrawer).toHaveBeenCalled();
  });

  it('clicking the explicit review button opens drawer', async () => {
    vi.mocked(getLexiconStats).mockResolvedValue({
      mainLexiconSize: 38,
      pendingCount: 5,
      lexiconVersion: 'v0.1',
    });

    const onOpenDrawer = vi.fn();
    render(<LexiconStatusCard onOpenDrawer={onOpenDrawer} refreshKey={0} />);

    await waitFor(() => {
      expect(screen.getByText('主词库')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: '审核候选词' }));
    expect(onOpenDrawer).toHaveBeenCalled();
  });
});
