import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { AnalysisRunResult } from '../../api/analyze';
import { NOTHING, SAMPLE } from '../../components/RelationGraph/fixtures';
import { useAnalysisStore } from '../../store/analysisStore';
import { useGraphStore } from '../../store/graphStore';
import LinkAgentPage from './index';

function show(result: AnalysisRunResult | null) {
  useAnalysisStore.setState({ lastResult: result });
  return render(<MemoryRouter><LinkAgentPage /></MemoryRouter>);
}

beforeEach(() => useGraphStore.getState().resetGraphStore());

describe('LinkAgentPage', () => {
  it('offers the sample or the import page when there is no result', () => {
    show(null);
    expect(screen.getByText('暂无实体与关系数据')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '跑一遍样例' })).toBeEnabled();
    expect(screen.getByRole('link', { name: '前往情报导入' })).toHaveAttribute('href', '/import');
    expect(screen.queryByRole('link', { name: /下一步/ })).toBeNull();
    expect(screen.queryByTestId('relation-graph')).toBeNull();
  });

  it('counts only what the result holds', () => {
    show(SAMPLE);
    const header = screen.getByRole('heading', { level: 1 }).closest('header')!;
    expect(header).toHaveTextContent('5个实体');
    expect(header).toHaveTextContent('3条关系');
    expect(header).toHaveTextContent('2种关系类型');
  });

  it('groups the entities by type', () => {
    show(SAMPLE);
    const side = screen.getByRole('complementary', { name: '实体与绑定方法' });
    expect(within(side).getAllByRole('list').map((list) => list.getAttribute('aria-label')).filter(Boolean))
      .toEqual(['账号，1 个', '群组，1 个', '工具，1 个', '黑话，1 个', '联系方式，1 个']);
  });

  it('uses one pick for the entity list, the map, the original sentence and the relation list', () => {
    show(SAMPLE);
    fireEvent.click(within(screen.getByRole('list', { name: '账号，1 个' })).getByRole('button'));
    expect(within(screen.getByTestId('relation-graph')).getByRole('button', { pressed: true })).toHaveAccessibleName(/^wx_\*{4}abc，/);
    expect(screen.getByRole('region', { name: '原文' })).toHaveTextContent('加微信 wx_****abc 进福利群');
    expect(screen.getByRole('button', { name: '只看「wx_****abc」的 2 条关系' })).toBeInTheDocument();
  });

  it('shows the original sentence of a relation with both ends marked', () => {
    show(SAMPLE);
    fireEvent.click(within(screen.getByRole('table')).getByRole('button', { name: 'wx_****abc 引流至 福利群' }));
    const marks = screen.getByRole('region', { name: '原文' }).querySelectorAll('mark');
    expect(Array.from(marks).map((mark) => mark.textContent)).toEqual(['wx_****abc', '福利群']);
  });

  it('renders a result without entities', () => {
    show(NOTHING);
    expect(screen.getByText('这批材料没有抽出实体。')).toBeInTheDocument();
    expect(screen.getByText(/暂无关系数据/)).toBeInTheDocument();
  });

  it('leads to the steps before and after', () => {
    show(SAMPLE);
    expect(screen.getByRole('link', { name: '上一步：合规清洗' })).toHaveAttribute('href', '/clean');
    expect(screen.getByRole('link', { name: '下一步：分析看板' })).toHaveAttribute('href', '/dashboard');
  });
});
