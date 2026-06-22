import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import PageHeader from './index';

describe('PageHeader', () => {
  it('renders title, subtitle and extra actions', () => {
    render(
      <PageHeader
        title="分析看板"
        subtitle="可信、可追溯的情报研判结果"
        extra={<button type="button">上传更多</button>}
      />,
    );

    expect(screen.getByText('分析看板')).toBeInTheDocument();
    expect(screen.getByText('可信、可追溯的情报研判结果')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '上传更多' })).toBeInTheDocument();
  });
});
