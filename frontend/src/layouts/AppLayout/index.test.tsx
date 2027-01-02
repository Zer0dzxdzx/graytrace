import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BrowserRouter, MemoryRouter, Route, Routes } from 'react-router-dom';
import type { AnalysisCase } from '../../api/cases';
import {
  caseOf,
  FakeCaseServer,
  forgetAll,
  onMessage,
  SAMPLE_MESSAGES,
  snapshotOf,
} from '../../case/fixtures';
import { caseSession, dropSession } from '../../case/session';
import PageTitle from '../../components/PageTitle';
import { notice } from '../../routes';
import { useAnalysisStore } from '../../store/analysisStore';
import { rememberHome } from '../../utils/homeLink';
import AppLayout from './index';
import { refreshNewWords, useNewWords } from './newWords';

const JUDGED = { reviewDecisions: [1, 3, 5].map((n) => onMessage(n, 'approved')) };
const store = useAnalysisStore.getState();
let pendingCount = 0;

/** 服务器里有这几个案件 */
function serve(...cases: AnalysisCase[]) {
  const server = new FakeCaseServer(...cases);
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) =>
    String(input).endsWith('/lexicon/stats')
      ? Response.json({
          ok: true,
          data: { mainLexiconSize: 1, pendingCount, lexiconVersion: '1' },
          error: null,
        })
      : server.fetch(input, init),
  );
  return server;
}

beforeEach(() => {
  pendingCount = 0;
  forgetAll();
  useNewWords.setState({ count: 0 });
  serve(caseOf());
});
afterEach(() => {
  dropSession('c1');
  vi.unstubAllGlobals();
});

const show = (path: string, state?: unknown) =>
  render(
    <MemoryRouter initialEntries={[{ pathname: path, state }]}>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="*" element={<p>页面内容</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );

const line = () => screen.getByRole('navigation', { name: '这个案件' });
const reached = () => line().style.getPropertyValue('--reached');
/** 画成灰的几站，也就是还没走到的 */
const greyed = () =>
  Array.from(line().querySelectorAll('.app-stop--ahead'), (stop) => stop.textContent);
const here = () =>
  within(line())
    .queryAllByRole('link', { current: 'step' })
    .map((stop) => stop.textContent);

describe('四站', () => {
  it('has the four stops, and only the import can be opened before there is a case', () => {
    show('/cases');
    const stops = within(line()).getAllByRole('link');
    expect(stops.map((stop) => stop.textContent)).toEqual(['导入', '研判', '处置', '报告']);
    expect(stops.map((stop) => stop.getAttribute('href'))).toEqual(['/import', null, null, null]);
    expect(stops[3]).toHaveAttribute('aria-disabled', 'true');
  });

  it('greys out every step after the import while there is no case, on any page', () => {
    for (const path of ['/cases', '/lexicon', '/sources', '/import']) {
      const { unmount } = show(path);
      expect(greyed()).toEqual(['研判', '处置', '报告']);
      expect(reached()).toBe('0');
      unmount();
    }
  });

  it('draws the line to 研判 while messages are open, with the later stops grey but open to visit', async () => {
    show('/cases/c1');
    await waitFor(() => expect(caseSession('c1').store.getState().load).toBe('ready'));
    expect(reached()).toBe(String(1 / 3));
    expect(greyed()).toEqual(['处置', '报告']);
    expect(within(line()).getByRole('link', { name: '报告' })).toHaveAttribute(
      'href',
      '/cases/c1/report',
    );
  });

  it('draws the line to the end once everything is judged, and back again after an undo', async () => {
    serve(caseOf(SAMPLE_MESSAGES, { reviewDecisions: JUDGED.reviewDecisions.slice(0, 2) }));
    show('/cases/c1');
    await waitFor(() => expect(caseSession('c1').store.getState().load).toBe('ready'));
    act(() => void caseSession('c1').judge('m5', 'confirmed'));
    expect(reached()).toBe('1');
    expect(greyed()).toEqual([]);
    act(() => void caseSession('c1').undo());
    expect(reached()).toBe(String(1 / 3));
  });

  it('follows the last opened case on other pages, reading it again after a reload', async () => {
    serve(caseOf(SAMPLE_MESSAGES, JUDGED));
    store.openCase('c1');
    show('/lexicon');
    await waitFor(() => expect(reached()).toBe('1'));
    expect(within(line()).getByRole('link', { name: '处置' })).toHaveAttribute(
      'href',
      '/cases/c1/actions',
    );
  });

  it('starts over while the next batch is being imported', () => {
    store.openCase('c1');
    show('/import/shot');
    expect(reached()).toBe('0');
    expect(here()).toEqual(['导入']);
    expect(within(line()).getByText('研判').parentElement).toHaveAttribute('aria-disabled', 'true');
  });

  it('marks the stop of the page that is open, and none on pages that are not a stop', () => {
    const at: Record<string, string[]> = {
      '/import': ['导入'],
      '/cases/c1': ['研判'],
      '/cases/c1/actions': ['处置'],
      '/cases/c1/report': ['报告'],
      '/cases/c1/': ['研判'],
      '/cases/c1/actions/': ['处置'],
      '/cases': [],
      '/lexicon': [],
    };
    for (const [path, names] of Object.entries(at)) {
      const { unmount } = show(path);
      expect(here()).toEqual(names);
      unmount();
    }
  });

  it('treats a case that cannot be found as no case', async () => {
    show('/cases/gone');
    await waitFor(() => expect(greyed()).toEqual(['研判', '处置', '报告']));
    dropSession('gone');
  });

  it('opens the stops for a result that was not saved as a case', () => {
    store.keepDraft(
      { title: '草稿', snapshot: snapshotOf(SAMPLE_MESSAGES), problem: '没连上' },
      { texts: [] },
    );
    show('/cases/draft');
    expect(here()).toEqual(['研判']);
    expect(within(line()).getByRole('link', { name: '报告' })).toHaveAttribute(
      'href',
      '/cases/draft/report',
    );
  });
});

describe('其他页面', () => {
  it('links the three other pages and marks only the one that is open', () => {
    show('/cases');
    const links = within(screen.getByRole('navigation', { name: '其他页面' })).getAllByRole('link');
    expect(
      links.map((link) => [
        link.textContent,
        link.getAttribute('href'),
        link.getAttribute('aria-current'),
      ]),
    ).toEqual([
      ['案件', '/cases', 'page'],
      ['黑话词库', '/lexicon', null],
      ['采集来源', '/sources', null],
    ]);
  });

  it('does not mark 案件 inside a case', () => {
    show('/cases/c1');
    expect(screen.getByRole('link', { name: '案件' })).not.toHaveAttribute('aria-current');
  });

  it('shows how many new words wait, and updates when a page says so', async () => {
    pendingCount = 3;
    show('/cases');
    expect(await screen.findByText('3 个新词')).toBeInTheDocument();
    pendingCount = 0;
    await act(refreshNewWords);
    expect(screen.queryByText(/个新词/)).toBeNull();
  });

  it('keeps the last known number when the count cannot be read', async () => {
    useNewWords.setState({ count: 2 });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await refreshNewWords();
    expect(useNewWords.getState().count).toBe(2);
  });
});

describe('外框', () => {
  it('links the brand back to the home page in the language it was left in', () => {
    rememberHome('/?lang=en');
    show('/cases');
    const brand = screen.getByRole('link', { name: /GrayTrace/ });
    expect(brand).toHaveAttribute('href', '/?lang=en');
    expect(within(brand).getByRole('img', { name: 'GrayTrace 图标' })).toBeInTheDocument();
    expect(within(brand).getByText('黑灰产情报研判')).toBeInTheDocument();
  });

  it('renders the routed page inside the main landmark, which the skip link targets', () => {
    show('/cases');
    const main = screen.getByRole('main');
    expect(within(main).getByText('页面内容')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '跳到正文' })).toHaveAttribute('href', `#${main.id}`);
  });

  it('skips to the content without changing the address', () => {
    window.history.replaceState({ usr: { from: 'list' } }, '', '/cases/c1/report#section-003');
    render(
      <BrowserRouter>
        <AppLayout />
      </BrowserRouter>,
    );

    // fireEvent 返回 false 表示默认的跳转被拦下了
    expect(fireEvent.click(screen.getByRole('link', { name: '跳到正文' }))).toBe(false);
    expect(screen.getByRole('main')).toHaveFocus();
    expect(window.location.hash).toBe('#section-003');
    expect(window.history.state.usr).toEqual({ from: 'list' });
  });

  it('puts the focus on the new title after a page change, but not when the app opens', () => {
    render(
      <MemoryRouter initialEntries={['/cases']}>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="cases" element={<PageTitle key="cases" title="案件列表" />} />
            <Route path="lexicon" element={<PageTitle key="lexicon" title="词库页" />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(document.body).toHaveFocus();
    const link = screen.getByRole('link', { name: /黑话词库/ });
    link.focus();
    fireEvent.click(link);
    expect(screen.getByRole('heading', { name: '词库页' })).toHaveFocus();
  });

  it('names the browser tab after the page, and after the case inside a case', async () => {
    show('/lexicon');
    expect(document.title).toBe('黑话词库 · GrayTrace');
    cleanup();
    show('/cases/c1/actions');
    await waitFor(() => expect(document.title).toBe('学习群引流 · 处置 · GrayTrace'));
  });

  it('says what a redirect brought along, and nothing for other states', () => {
    const { unmount } = show('/cases', notice('这份报告不在你的案件里。'));
    expect(screen.getByRole('status')).toHaveTextContent('这份报告不在你的案件里。');
    unmount();
    show('/cases', { from: 'list' });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('says it only once, not again after a reload', () => {
    window.history.replaceState(
      { usr: notice('这份报告不在你的案件里。'), key: 'k', idx: 0 },
      '',
      '/cases',
    );
    const open = () =>
      render(
        <BrowserRouter>
          <AppLayout />
        </BrowserRouter>,
      );
    const { unmount } = open();
    expect(screen.getByRole('status')).toHaveTextContent('这份报告不在你的案件里。');
    unmount();
    open();
    expect(screen.queryByRole('status')).toBeNull();
    expect(window.history.state).toMatchObject({ key: 'k', idx: 0 });
  });
});
