import { Suspense } from 'react';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ReportPage } from './lazy';

vi.mock('./Case/Report', () => ({ default: () => <p>报告</p> }));

const show = () =>
  render(
    <Suspense fallback="正在加载">
      <ReportPage />
    </Suspense>,
  );

it('shows the loading text only while the page is still being downloaded', async () => {
  const { unmount } = show();
  expect(screen.getByText('正在加载')).toBeInTheDocument();
  expect(await screen.findByText('报告')).toBeInTheDocument();
  unmount();

  // 已经下载过，第一次画就是页面本身
  show();
  expect(screen.getByText('报告')).toBeInTheDocument();
  expect(screen.queryByText('正在加载')).toBeNull();
});
