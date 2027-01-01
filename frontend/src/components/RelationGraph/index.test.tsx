import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { AnalysisRunResult } from '../../api/analyze';
import { useGraphStore } from '../../store/graphStore';
import SourceStrip from '../SourceStrip';
import { NOTHING, SAMPLE } from './fixtures';
import RelationGraph from './index';
import { usePick } from './usePick';

/** 和页面一样：图谱加原文条，共用一个选中 */
function Page({ data }: { data: AnalysisRunResult }) {
  const { model, view, open, pick, clear, close } = usePick(data);
  return (
    <>
      <RelationGraph model={model} view={view} onPick={pick} onClear={clear} />
      <SourceStrip quotes={view?.quotes ?? []} why={view?.why} open={open} onClose={close} />
    </>
  );
}

const renderPage = (data: AnalysisRunResult = SAMPLE) => render(<MemoryRouter><Page data={data} /></MemoryRouter>);
const map = () => screen.getByTestId('relation-graph');
const item = (name: RegExp) => within(map()).getByRole('button', { name });
const strip = () => screen.getByRole('region', { name: '原文' });
const relationCount = () => within(map()).queryAllByRole('button', { name: /^关系：/ }).length;
const store = () => useGraphStore.getState();

beforeEach(() => store().resetGraphStore());

describe('RelationGraph', () => {
  it('renders search, filters, map, legend and zoom', () => {
    renderPage();
    expect(screen.getByRole('heading', { name: '关系图谱' })).toBeInTheDocument();
    expect(screen.getByLabelText('搜索实体')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '筛选' })).toBeInTheDocument();
    expect(map()).toBeInTheDocument();
    expect(screen.getByRole('list', { name: '图例' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: '缩放图谱' })).toBeInTheDocument();
  });

  it('shows the original sentence of an entity when it is clicked', () => {
    renderPage();
    fireEvent.click(item(/^wx_\*{4}abc，/));
    expect(strip()).toHaveTextContent('加微信 wx_****abc 进福利群');
    expect(within(strip()).getByText('wx_****abc', { selector: 'mark' })).toBeInTheDocument();
    expect(store().selectedEntityId).toBe('e-1');
  });

  it('links to the report from the picked entity, only when there is a report', () => {
    const { unmount } = renderPage();
    fireEvent.click(item(/^wx_\*{4}abc，/));
    expect(within(strip()).getByRole('link', { name: '在报告中查看' })).toHaveAttribute('href', '/report/rpt-1#entity-e-1');
    unmount();
    store().resetGraphStore();
    renderPage({ ...SAMPLE, report: null });
    fireEvent.click(item(/^wx_\*{4}abc，/));
    expect(within(strip()).queryByRole('link')).toBeNull();
  });

  it('closes the sheet but keeps the entity picked', () => {
    const { container } = renderPage();
    fireEvent.click(item(/^wx_\*{4}abc，/));
    expect(container.querySelector('.wb-source--open')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '关闭原文' }));
    expect(container.querySelector('.wb-source--open')).toBeNull();
    expect(item(/^wx_\*{4}abc，/)).toHaveAttribute('aria-pressed', 'true');
  });

  it('draws only what matches the filters, says how much, and can clear them', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: '筛选' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /使用工具/ }));
    expect(relationCount()).toBe(1);
    expect(screen.getByRole('status')).toHaveTextContent('筛出 1 条材料，1 条关系。');
    fireEvent.click(screen.getByRole('button', { name: '清除筛选' }));
    expect(relationCount()).toBe(3);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('says so when nothing matches', () => {
    renderPage();
    act(() => store().setSearchQuery('nonexistent'));
    expect(screen.queryByTestId('relation-graph')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('没有符合条件的实体或关系。');
  });

  it('says how many entities have no relation and draws them on request', () => {
    renderPage();
    expect(within(map()).queryByRole('button', { name: /^纯C源，/ })).toBeNull();
    expect(screen.getByText(/1 个实体没有连出关系，没有画在图上。/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '也画出来' }));
    expect(item(/^纯C源，/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '不画它们' }));
    expect(within(map()).queryByRole('button', { name: /^纯C源，/ })).toBeNull();
  });

  it('clears the filters and the pick with Escape', () => {
    renderPage();
    fireEvent.click(item(/^wx_\*{4}abc，/));
    act(() => store().setSearchQuery('wx'));
    fireEvent.keyDown(item(/^材料 1，/), { key: 'Escape' });
    expect(store().searchQuery).toBe('');
    expect(store().selectedEntityId).toBeNull();
    expect(relationCount()).toBe(3);
  });

  it('forgets the filters when the page is left', () => {
    const { unmount } = renderPage();
    act(() => store().toggleTypeFilter('tool'));
    unmount();
    expect(store().typeFilter).toEqual([]);
  });

  it('shows a placeholder and no controls when there are no entities', () => {
    renderPage(NOTHING);
    expect(screen.getByText('暂无实体数据')).toBeInTheDocument();
    expect(screen.queryByLabelText('搜索实体')).toBeNull();
    expect(screen.queryByTestId('relation-graph')).toBeNull();
  });

  it('draws messages that gave no entities instead of failing', () => {
    renderPage({ ...NOTHING, cleanIntels: SAMPLE.cleanIntels });
    expect(within(map()).getAllByRole('button', { name: /没有抽出实体$/ })).toHaveLength(3);
  });
});
