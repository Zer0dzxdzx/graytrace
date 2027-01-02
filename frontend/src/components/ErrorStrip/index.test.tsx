import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import ErrorStrip from './index';

it('says what failed and why, and retries', () => {
  const retry = vi.fn();
  const { rerender } = render(
    <ErrorStrip title="分析没成功，连不上服务器。" onRetry={retry}>
      你贴的文字还在下面。
    </ErrorStrip>,
  );
  expect(screen.getByRole('alert')).toHaveTextContent(
    '分析没成功，连不上服务器。你贴的文字还在下面。',
  );
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  expect(retry).toHaveBeenCalledOnce();

  rerender(<ErrorStrip title="分析没成功，连不上服务器。" onRetry={retry} isRetrying />);
  expect(screen.getByRole('button', { name: '正在重试…' })).toBeDisabled();
});

it('has no button when trying again would not help', () => {
  render(<ErrorStrip title="这张图太大。" />);
  expect(screen.queryByRole('button')).toBeNull();
});
