import { beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { formatTime } from '../../../utils/time';
import LexiconPendingDrawer from './LexiconPendingDrawer';
import {
  acceptLexiconCandidate,
  getLexiconMainTerms,
  getLexiconPending,
  mergeLexiconCandidate,
  rejectLexiconCandidate,
} from '../../../api/lexicon';

vi.mock('../../../api/lexicon', () => ({
  acceptLexiconCandidate: vi.fn(),
  getLexiconStats: vi.fn(),
  getLexiconMainTerms: vi.fn(),
  getLexiconPending: vi.fn(),
  mergeLexiconCandidate: vi.fn(),
  rejectLexiconCandidate: vi.fn(),
}));

const candidates = [
  {
    slang: '杀猪盘',
    frequency: 12,
    sourceIntels: ['intel_001', 'intel_005'],
    contexts: ['群聊', '私聊'],
    firstSeen: '2026-05-01T08:00:00Z',
    lastSeen: '2026-06-01T12:00:00Z',
  },
  {
    slang: '割韭菜',
    frequency: 8,
    sourceIntels: ['intel_003'],
    contexts: ['群聊'],
    firstSeen: '2026-05-10T10:00:00Z',
    lastSeen: '2026-06-02T15:00:00Z',
  },
];

describe('LexiconPendingDrawer', () => {
  beforeEach(() => {
    vi.mocked(acceptLexiconCandidate).mockReset();
    vi.mocked(getLexiconMainTerms).mockReset();
    vi.mocked(getLexiconPending).mockReset();
    vi.mocked(mergeLexiconCandidate).mockReset();
    vi.mocked(rejectLexiconCandidate).mockReset();
  });

  it('renders candidates on open', async () => {
    vi.mocked(getLexiconPending).mockResolvedValue(candidates);
    vi.mocked(getLexiconMainTerms).mockResolvedValue([{ word: '进群', aliases: [] }]);

    render(<LexiconPendingDrawer open={true} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText('"杀猪盘"')).toBeInTheDocument();
    });

    expect(screen.getByText('黑话词库审核')).toBeInTheDocument();
    expect(screen.getByText('这是词库审核，不是案件风险复核。')).toBeInTheDocument();
    expect(
      screen.getByText('分析时会找出疑似新黑话；人工确认后才写入主词库，用于后续黑话命中和风险识别。'),
    ).toBeInTheDocument();
    expect(screen.getByText('人工审核后入库')).toBeInTheDocument();
    expect(screen.getByText('影响后续识别')).toBeInTheDocument();
    expect(screen.getByText('通过：确认是新黑话，加入主词库')).toBeInTheDocument();
    expect(screen.getByText('合并：作为已有主词的别名或变体')).toBeInTheDocument();
    expect(screen.getByText('驳回：误报、泛词或不收录')).toBeInTheDocument();
    expect(screen.getByText('"割韭菜"')).toBeInTheDocument();
    expect(screen.getByText('出现 12 次')).toBeInTheDocument();
    expect(screen.getByText('出现 8 次')).toBeInTheDocument();
    expect(
      screen.getByText('来源：intel_001 · intel_005'),
    ).toBeInTheDocument();
    expect(screen.getByText('命令行备用入口')).toBeInTheDocument();
    expect(screen.getByText('uv run python scripts/review-lexicon.py')).toBeInTheDocument();
    expect(screen.getByText(`最近出现：${formatTime('2026-06-01T12:00:00Z')}`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '通过 杀猪盘' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '合并 杀猪盘' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '驳回 杀猪盘' })).toBeInTheDocument();
  });

  it('puts one ellipsis around a clip, even when the clip brings its own', async () => {
    vi.mocked(getLexiconPending).mockResolvedValue([{ ...candidates[0], contexts: ['...先做一轮压力测试...', '新开的口子'] }]);
    vi.mocked(getLexiconMainTerms).mockResolvedValue([]);
    render(<LexiconPendingDrawer open={true} onClose={vi.fn()} />);

    const clips = await screen.findByRole('list', { name: '例句' });
    expect(Array.from(clips.children, (clip) => clip.textContent)).toEqual(['…先做一轮压力测试…', '…新开的口子…']);
  });

  it('shows empty state when no candidates', async () => {
    vi.mocked(getLexiconPending).mockResolvedValue([]);
    vi.mocked(getLexiconMainTerms).mockResolvedValue([]);

    render(<LexiconPendingDrawer open={true} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(
        screen.getByText('暂无待审候选词。新词要靠大模型联网分析才能发现，离线时不会增加。'),
      ).toBeInTheDocument();
    });
  });

  it('shows backend failure without fake candidates', async () => {
    vi.mocked(getLexiconPending).mockRejectedValue(new Error('fail'));
    vi.mocked(getLexiconMainTerms).mockResolvedValue([]);

    render(<LexiconPendingDrawer open={true} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText('候选区加载失败')).toBeInTheDocument();
    });
    expect(screen.queryByText('freq 12')).not.toBeInTheDocument();
  });

  it('keeps accept and reject available when merge targets fail to load', async () => {
    vi.mocked(getLexiconPending)
      .mockResolvedValueOnce(candidates)
      .mockResolvedValueOnce([candidates[1]]);
    vi.mocked(getLexiconMainTerms).mockRejectedValue(new Error('main lexicon file is corrupted'));
    vi.mocked(acceptLexiconCandidate).mockResolvedValue({
      action: 'accepted',
      slang: '杀猪盘',
      lexiconVersion: 'v2',
      targetWord: null,
    });

    render(<LexiconPendingDrawer open={true} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText('"杀猪盘"')).toBeInTheDocument();
    });
    expect(screen.getByText('合并目标加载失败')).toBeInTheDocument();
    expect(screen.getByText('main lexicon file is corrupted；通过和驳回仍可继续。')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '通过 杀猪盘' }));
    fireEvent.click(screen.getByRole('button', { name: '确认通过 杀猪盘' }));

    await waitFor(() => {
      expect(acceptLexiconCandidate).toHaveBeenCalledWith('杀猪盘');
    });
    await waitFor(() => {
      expect(screen.queryByText('"杀猪盘"')).not.toBeInTheDocument();
    });
  });

  it('accepts a candidate and refreshes the queue', async () => {
    vi.mocked(getLexiconPending)
      .mockResolvedValueOnce(candidates)
      .mockResolvedValueOnce([candidates[1]]);
    vi.mocked(getLexiconMainTerms).mockResolvedValue([{ word: '进群', aliases: [] }]);
    vi.mocked(acceptLexiconCandidate).mockResolvedValue({
      action: 'accepted',
      slang: '杀猪盘',
      lexiconVersion: 'v2',
      targetWord: null,
    });
    const onReviewed = vi.fn();

    render(<LexiconPendingDrawer open={true} onClose={vi.fn()} onReviewed={onReviewed} />);

    await waitFor(() => {
      expect(screen.getByText('"杀猪盘"')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: '通过 杀猪盘' }));
    expect(acceptLexiconCandidate).not.toHaveBeenCalled();
    expect(screen.getByText('确认通过后会把该候选词写入主词库。')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '确认通过 杀猪盘' }));

    await waitFor(() => {
      expect(acceptLexiconCandidate).toHaveBeenCalledWith('杀猪盘');
    });
    await waitFor(() => {
      expect(screen.queryByText('"杀猪盘"')).not.toBeInTheDocument();
    });
    expect(onReviewed).toHaveBeenCalled();
    expect(screen.getByText('审核已完成')).toBeInTheDocument();
    expect(screen.getByText('已通过「杀猪盘」，已写入主词库 v2。')).toBeInTheDocument();
    expect(screen.getByText('"割韭菜"')).toBeInTheDocument();
  });

  it('passes a server review token to review actions when provided', async () => {
    vi.mocked(getLexiconPending)
      .mockResolvedValueOnce(candidates)
      .mockResolvedValueOnce([candidates[1]]);
    vi.mocked(getLexiconMainTerms).mockResolvedValue([{ word: '进群', aliases: [] }]);
    vi.mocked(acceptLexiconCandidate).mockResolvedValue({
      action: 'accepted',
      slang: '杀猪盘',
      lexiconVersion: 'v2',
      targetWord: null,
    });

    render(<LexiconPendingDrawer open={true} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText('"杀猪盘"')).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText('服务器审核 Token（可选）'), {
      target: { value: 'server-secret' },
    });
    fireEvent.click(screen.getByRole('button', { name: '通过 杀猪盘' }));
    fireEvent.click(screen.getByRole('button', { name: '确认通过 杀猪盘' }));

    await waitFor(() => {
      expect(acceptLexiconCandidate).toHaveBeenCalledWith('杀猪盘', 'server-secret');
    });
  });

  it('keeps the success confirmation visible when refresh fails after a written review', async () => {
    vi.mocked(getLexiconPending)
      .mockResolvedValueOnce(candidates)
      .mockRejectedValueOnce(new Error('refresh failed'));
    vi.mocked(getLexiconMainTerms).mockResolvedValue([{ word: '进群', aliases: [] }]);
    vi.mocked(acceptLexiconCandidate).mockResolvedValue({
      action: 'accepted',
      slang: '杀猪盘',
      lexiconVersion: 'v2',
      targetWord: null,
    });

    render(<LexiconPendingDrawer open={true} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText('"杀猪盘"')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: '通过 杀猪盘' }));
    fireEvent.click(screen.getByRole('button', { name: '确认通过 杀猪盘' }));

    await waitFor(() => {
      expect(acceptLexiconCandidate).toHaveBeenCalledWith('杀猪盘');
    });
    await waitFor(() => {
      expect(screen.queryByText('"杀猪盘"')).not.toBeInTheDocument();
    });
    expect(screen.getByText('审核已完成')).toBeInTheDocument();
    expect(screen.getByText('已通过「杀猪盘」，已写入主词库 v2。')).toBeInTheDocument();
    expect(screen.getByText('候选区刷新失败')).toBeInTheDocument();
    expect(screen.getByText('审核已写入，但刷新候选区失败：refresh failed')).toBeInTheDocument();
    expect(screen.queryByText('审核操作失败')).not.toBeInTheDocument();
  });

  it('merges a candidate into a selected main term', async () => {
    vi.mocked(getLexiconPending)
      .mockResolvedValueOnce(candidates)
      .mockResolvedValueOnce([candidates[1]]);
    vi.mocked(getLexiconMainTerms).mockResolvedValue([
      { word: '进群', aliases: ['拉群'] },
      { word: '纯C源', aliases: [] },
    ]);
    vi.mocked(mergeLexiconCandidate).mockResolvedValue({
      action: 'merged',
      slang: '杀猪盘',
      lexiconVersion: 'v2',
      targetWord: '进群',
    });

    render(<LexiconPendingDrawer open={true} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText('"杀猪盘"')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: '合并 杀猪盘' }));
    fireEvent.change(screen.getByLabelText('选择合并目标 杀猪盘'), {
      target: { value: '进群' },
    });
    fireEvent.click(screen.getByRole('button', { name: '确认合并 杀猪盘' }));

    await waitFor(() => {
      expect(mergeLexiconCandidate).toHaveBeenCalledWith('杀猪盘', '进群');
    });
    expect(screen.getByText('审核已完成')).toBeInTheDocument();
    expect(screen.getByText('已合并「杀猪盘」到「进群」，当前版本 v2。')).toBeInTheDocument();
  });

  it('rejects a candidate with reason', async () => {
    vi.mocked(getLexiconPending)
      .mockResolvedValueOnce(candidates)
      .mockResolvedValueOnce([candidates[1]]);
    vi.mocked(getLexiconMainTerms).mockResolvedValue([{ word: '进群', aliases: [] }]);
    vi.mocked(rejectLexiconCandidate).mockResolvedValue({
      action: 'rejected',
      slang: '杀猪盘',
      lexiconVersion: 'v1',
      targetWord: null,
    });

    render(<LexiconPendingDrawer open={true} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText('"杀猪盘"')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: '驳回 杀猪盘' }));
    expect(screen.getByText('驳回原因（可选）')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('可选：填写误报、泛词、已有同义词等原因')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('驳回原因 杀猪盘'), {
      target: { value: '误报' },
    });
    fireEvent.click(screen.getByRole('button', { name: '确认驳回 杀猪盘' }));

    await waitFor(() => {
      expect(rejectLexiconCandidate).toHaveBeenCalledWith('杀猪盘', '误报');
    });
    expect(screen.getByText('审核已完成')).toBeInTheDocument();
    expect(screen.getByText('已驳回「杀猪盘」，原因：误报。')).toBeInTheDocument();
  });

  it('rejects a candidate without reason and tells the reviewer it was optional', async () => {
    vi.mocked(getLexiconPending)
      .mockResolvedValueOnce(candidates)
      .mockResolvedValueOnce([candidates[1]]);
    vi.mocked(getLexiconMainTerms).mockResolvedValue([{ word: '进群', aliases: [] }]);
    vi.mocked(rejectLexiconCandidate).mockResolvedValue({
      action: 'rejected',
      slang: '杀猪盘',
      lexiconVersion: 'v1',
      targetWord: null,
    });

    render(<LexiconPendingDrawer open={true} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText('"杀猪盘"')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: '驳回 杀猪盘' }));
    fireEvent.click(screen.getByRole('button', { name: '确认驳回 杀猪盘' }));

    await waitFor(() => {
      expect(rejectLexiconCandidate).toHaveBeenCalledWith('杀猪盘', '');
    });
    expect(screen.getByText('审核已完成')).toBeInTheDocument();
    expect(screen.getByText('已驳回「杀猪盘」，未填写原因。')).toBeInTheDocument();
  });

  it('keeps candidate visible when review action fails', async () => {
    vi.mocked(getLexiconPending).mockResolvedValue(candidates);
    vi.mocked(getLexiconMainTerms).mockResolvedValue([{ word: '进群', aliases: [] }]);
    vi.mocked(acceptLexiconCandidate).mockRejectedValue(new Error('candidate already covered'));

    render(<LexiconPendingDrawer open={true} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText('"杀猪盘"')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: '通过 杀猪盘' }));
    fireEvent.click(screen.getByRole('button', { name: '确认通过 杀猪盘' }));

    await waitFor(() => {
      expect(screen.getByText('candidate already covered')).toBeInTheDocument();
    });
    expect(screen.getByText('"杀猪盘"')).toBeInTheDocument();
  });
});
