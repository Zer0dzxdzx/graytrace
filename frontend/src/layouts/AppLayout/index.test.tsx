import { beforeEach, describe, it, expect } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { BrowserRouter, MemoryRouter, Route, Routes } from 'react-router-dom';
import AppLayout from './index';
import { SAMPLE } from '../../components/RelationGraph/fixtures';
import { rememberHome } from '../../utils/homeLink';
import { useAnalysisStore } from '../../store/analysisStore';

beforeEach(() => useAnalysisStore.getState().clear());

describe('AppLayout', () => {
  it('renders navigation items', () => {
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppLayout />
      </MemoryRouter>,
    );

    expect(screen.getByText('情报导入')).toBeInTheDocument();
    expect(screen.getByText('研判报告')).toBeInTheDocument();
    expect(screen.getByText('分析看板')).toBeInTheDocument();
  });

  it('disables report navigation before a report exists', () => {
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppLayout />
      </MemoryRouter>,
    );

    expect(screen.getByRole('button', { name: /研判报告/ })).toBeDisabled();
  });

  it('highlights the active route nav tab', () => {
    render(
      <MemoryRouter initialEntries={['/import']}>
        <AppLayout />
      </MemoryRouter>,
    );

    const importItem = screen.getByRole('button', { name: /情报导入/ });
    expect(importItem).toHaveClass('app-header__tab--active');
    expect(importItem).toHaveAttribute('aria-current', 'page');
  });

  it('renders header brand and status indicator', () => {
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppLayout />
      </MemoryRouter>,
    );

    expect(screen.getByRole('img', { name: 'GrayTrace 图标' })).toBeInTheDocument();
    expect(screen.getByText('GrayTrace')).toBeInTheDocument();
    expect(screen.getByText('黑灰产情报研判')).toBeInTheDocument();
    expect(screen.getByText(/系统就绪/)).toBeInTheDocument();
  });

  it('links the brand back to the home page in the language it was left in', () => {
    rememberHome('/?lang=en');
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppLayout />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: /GrayTrace/ })).toHaveAttribute('href', '/?lang=en');
  });

  it('renders the routed page inside the main landmark, which the skip link targets', () => {
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="dashboard" element={<p>页面内容</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    const main = screen.getByRole('main');
    expect(within(main).getByText('页面内容')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '跳到正文' })).toHaveAttribute('href', `#${main.id}`);
  });

  /** 画成灰线的步骤，也就是还没有结果可看的 */
  function greyed(path: string) {
    const { container, unmount } = render(<MemoryRouter initialEntries={[path]}><AppLayout /></MemoryRouter>);
    const steps = Array.from(container.querySelectorAll('.app-route__step--ahead'), (step) => step.textContent);
    unmount();
    return steps;
  }

  it('greys out every step while there is no result, on any page', () => {
    const all = ['情报导入', '合规清洗', '关系绑定', '分析看板', '研判报告'];
    for (const path of ['/link', '/review', '/collectors']) expect(greyed(path)).toEqual(all);
  });

  it('greys out nothing once there is a result, and only the report when the result has none', () => {
    useAnalysisStore.getState().setResult([], SAMPLE);
    expect(greyed('/import')).toEqual([]);
    expect(greyed('/review')).toEqual([]);
    useAnalysisStore.getState().setResult([], { ...SAMPLE, report: null });
    expect(greyed('/link')).toEqual(['研判报告']);
  });

  it('skips to the content without changing the address, so a report opened from a case keeps its data', () => {
    window.history.replaceState({ usr: { analysisSnapshot: 'case' } }, '', '/report/rpt-1');
    render(<BrowserRouter><AppLayout /></BrowserRouter>);

    // fireEvent 返回 false 表示默认的跳转被拦下了
    expect(fireEvent.click(screen.getByRole('link', { name: '跳到正文' }))).toBe(false);
    expect(screen.getByRole('main')).toHaveFocus();
    expect(window.location.hash).toBe('');
    expect(window.history.state.usr).toEqual({ analysisSnapshot: 'case' });
  });

  it('opens and closes the phone menu, and closes it after picking a page', () => {
    render(
      <MemoryRouter initialEntries={['/import']}>
        <AppLayout />
      </MemoryRouter>,
    );

    const menu = screen.getByRole('button', { name: '菜单' });
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(menu);
    expect(menu).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(menu).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(menu);
    fireEvent.click(screen.getByRole('button', { name: '案件复核' }));
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: '案件复核' })).toHaveAttribute('aria-current', 'page');
  });

  /** 白线画到第几站、当前站的标记在第几站 */
  const drawnRoute = (container: HTMLElement) => {
    const route = container.querySelector<HTMLElement>('.app-route')!;
    return { filled: route.style.getPropertyValue('--filled'), at: route.style.getPropertyValue('--at'), marker: container.querySelectorAll('.app-route__here').length };
  };

  it('fills the line to the last step with a result, and moves the marker without touching the line', () => {
    const { container } = render(<MemoryRouter initialEntries={['/import']}><AppLayout /></MemoryRouter>);
    expect(drawnRoute(container)).toEqual({ filled: '0', at: '0', marker: 1 });

    act(() => useAnalysisStore.getState().setResult([], SAMPLE));
    expect(drawnRoute(container)).toEqual({ filled: '4', at: '0', marker: 1 });
    fireEvent.click(screen.getByRole('button', { name: '分析看板' }));
    expect(drawnRoute(container)).toEqual({ filled: '4', at: '3', marker: 1 });

    act(() => useAnalysisStore.getState().setResult([], { ...SAMPLE, report: null }));
    expect(drawnRoute(container).filled).toBe('3');
    act(() => useAnalysisStore.getState().clear());
    expect(drawnRoute(container)).toEqual({ filled: '0', at: '3', marker: 1 });
  });

  it('shows no marker on pages that are not a step', () => {
    const { container } = render(<MemoryRouter initialEntries={['/review']}><AppLayout /></MemoryRouter>);
    expect(drawnRoute(container).marker).toBe(0);
  });
});
