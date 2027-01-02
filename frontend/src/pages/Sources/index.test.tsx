import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BrowserRouter, Route, Routes, useParams } from 'react-router-dom';
import type { CollectorItem, CollectorRun, CollectorSource } from '../../api/collectors';
import { caseOf, SAMPLE_MESSAGES, snapshotOf, forgetAll } from '../../case/fixtures';
import SourcesPage from './index';

const sourceOf = (key: string, rest: Partial<CollectorSource> = {}): CollectorSource => ({
  key,
  label: key,
  category: 'osint',
  module: `backend.collectors.${key}`,
  complianceNote: '',
  inputHint: '',
  ...rest,
});
const SOURCES = {
  authorized: ['telegram_export', 'x_api', 'forum_rss'].map((key) => sourceOf(key)),
  publicOsint: ['urlhaus', 'cert', 'threathunter'].map((key) => sourceOf(key)),
};

const runOf = (
  date: string,
  sources: CollectorRun['sources'],
  rest: Partial<CollectorRun> = {},
): CollectorRun => ({ date, sources, itemCount: 1, fallbackCount: 0, ...rest });
const PUBLIC = runOf(
  '2026-06-01',
  { threathunter: 'ok_fallback', urlhaus: 'ok', cert: 'ok' },
  { itemCount: 5, fallbackCount: 1 },
);
const DEMO = runOf('2026-06-07', { forum_rss: 'ok', telegram_export: 'ok' }, { itemCount: 2 });

let serial = 0;
const itemOf = (
  sourcePlatform: string,
  content: string,
  rest: Partial<CollectorItem['collection']> = {},
): CollectorItem => ({
  id: `intel-${++serial}`,
  content,
  sourceType: 'authorized',
  createdAt: `2026-06-01T07:00:0${serial % 10}Z`,
  collection: {
    sourcePlatform,
    sourceUrlMasked: `${sourcePlatform}/<${serial}>`,
    collectedAt: '2026-06-01T07:50:11Z',
    collectorMethod: 'feed',
    complianceRef: 'robots.txt 允许',
    licenseNote: '只存标题和网址',
    ...rest,
  },
});
const PUBLIC_ITEMS = [
  itemOf('threathunter', '源可用性记录：本条仅保留来源。', {
    complianceRef: 'robots.txt fetch failed',
  }),
  itemOf('urlhaus', '采集到恶意 URL：****'),
  itemOf('urlhaus', '采集到恶意 URL：****'),
  itemOf('cert', '网络安全周报第 21 期'),
  itemOf('cert', '网络安全周报第 20 期'),
];
const DEMO_ITEMS = [
  itemOf('telegram_export', '加备用号 wx_****abc。'),
  itemOf('forum_rss', '新手入口在 ****。'),
];

type Answer = unknown | { status: number };
const isRefusal = (answer: Answer): answer is { status: number } =>
  typeof (answer as { status?: unknown }).status === 'number';

let answers: Record<string, Answer>;
let posts: Array<{ path: string; body: unknown }>;

beforeEach(() => {
  // jsdom 不会滚动
  Element.prototype.scrollIntoView = vi.fn();
  posts = [];
  answers = {
    '/api/collectors/sources': SOURCES,
    '/api/collectors/runs': { runs: [DEMO, PUBLIC] },
    '/api/collectors/runs/2026-06-01': { items: PUBLIC_ITEMS },
    '/api/collectors/runs/2026-06-07': { items: DEMO_ITEMS },
    '/api/lexicon/stats': { mainLexiconSize: 43, pendingCount: 0, lexiconVersion: 'v1' },
    '/api/analyze/run': snapshotOf(SAMPLE_MESSAGES.slice(0, 2)),
    '/api/cases': { ...caseOf(), id: 'made' },
  };
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const path = String(input);
    if (init.method === 'POST') posts.push({ path, body: JSON.parse(String(init.body)) });
    const answer = answers[path] ?? { status: 404 };
    return isRefusal(answer)
      ? Response.json({}, { status: answer.status })
      : Response.json({ ok: true, data: answer, error: null });
  });
  forgetAll();
});
afterEach(() => vi.unstubAllGlobals());

function Opened() {
  return <h1>打开了 {useParams().caseId}</h1>;
}

function open(path = '/sources') {
  window.history.replaceState(null, '', path);
  return render(
    <BrowserRouter useTransitions={false}>
      <Routes>
        <Route path="sources" element={<SourcesPage />} />
        <Route path="cases/:caseId" element={<Opened />} />
      </Routes>
    </BrowserRouter>,
  );
}

const batch = (date: string) => screen.findByRole('region', { name: `${date} 这一批` });
const rows = async (date: string) => {
  const region = await batch(date);
  return within(await within(region).findByRole('list')).getAllByRole('listitem');
};
const zone = () => within(screen.getByRole('complementary'));

describe('sources', () => {
  it('names the six sources and which of them need a consent first', async () => {
    open();
    expect(screen.getByText('正在加载…')).toBeInTheDocument();
    const telegram = (await screen.findByText('Telegram 导出')).closest('li')!;
    expect(telegram).toHaveTextContent('要授权用户自己导出的聊天记录');
    expect(screen.getByText('X 搜索').closest('li')).toHaveTextContent('要授权');
    expect(screen.getByText('论坛订阅').closest('li')).toHaveTextContent('公开');
    ['URLhaus', 'CERT 通告', 'ThreatHunter'].forEach((name) =>
      expect(screen.getByText(name, { selector: 'b' })).toBeInTheDocument(),
    );
  });

  it('counts them in the title and says what is collected', async () => {
    open();
    expect((await screen.findByText('个要授权')).parentElement).toHaveTextContent('2个要授权');
    expect(screen.getByText('个公开').parentElement).toHaveTextContent('4个公开');
    expect(screen.getByText('只收授权或公开的内容。')).toBeInTheDocument();
    expect(screen.getByText('「要授权」指聊天记录的主人或平台要先同意。')).toBeInTheDocument();
  });

  it('shows a source it does not know yet with the words of the server', async () => {
    answers['/api/collectors/sources'] = {
      ...SOURCES,
      publicOsint: [sourceOf('new_feed', { label: '新来源', complianceNote: '公开名单。' })],
    };
    open();
    expect((await screen.findByText('新来源')).closest('li')).toHaveTextContent(
      '新来源公开公开名单。',
    );
  });

  it('shows no invented numbers when the server is down, and reads again', async () => {
    const { '/api/collectors/runs': runs } = answers;
    answers['/api/collectors/runs'] = { status: 502 };
    open();
    expect(await screen.findByText('采集来源没有读出来。')).toBeInTheDocument();
    expect(screen.getByText('采集批次请求失败（502）')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: '采集来源' }).parentElement,
    ).not.toHaveTextContent(/\d/);

    answers['/api/collectors/runs'] = runs;
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await rows('2026-06-01')).toHaveLength(4);
    expect(screen.queryByText('采集来源没有读出来。')).not.toBeInTheDocument();
  });
});

describe('batches', () => {
  it('opens the newest public batch first and says what it holds', async () => {
    open();
    const region = within(await batch('2026-06-01'));
    expect(region.getByRole('heading', { name: '2026-06-01 公开来源，5 条' })).toBeInTheDocument();
    expect(region.getByText('其中 1 条是备用样本。')).toBeInTheDocument();
    expect(region.getByText('ThreatHunter 没采到内容。')).toBeInTheDocument();

    const links = zone().getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual([
      '2026-06-015 条1 条备用样本，ThreatHunter、URLhaus、CERT 通告',
      '2026-06-07 演示批次2 条模拟：论坛、Telegram',
    ]);
    expect(links[0]).toHaveAttribute('aria-current', 'true');
  });

  it('puts readable items first, folds equal ones and marks the backup sample', async () => {
    open();
    expect((await rows('2026-06-01')).map((row) => row.querySelector('div')!.textContent)).toEqual([
      '网络安全周报第 21 期',
      '网络安全周报第 20 期',
      '采集到恶意 URL：****同样的有 2 条',
      '这次没取到内容，只记下了来源。备用样本',
    ]);
  });

  it('keeps the basis and the licence of every item folded until asked for', async () => {
    open();
    const [, , equal, backup] = await rows('2026-06-01');
    expect(screen.queryByText('robots.txt 允许')).not.toBeInTheDocument();

    const button = within(equal).getByRole('button', { name: '第 3 条的依据和许可' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    // 两条的地址都在，一样的依据只写一次
    expect(within(equal).getAllByText(/^urlhaus\/</)).toHaveLength(2);
    expect(within(equal).getAllByText('robots.txt 允许')).toHaveLength(1);
    expect(within(equal).getByText('只存标题和网址')).toBeInTheDocument();
    fireEvent.click(button);
    expect(screen.queryByText('robots.txt 允许')).not.toBeInTheDocument();

    fireEvent.click(within(backup).getByRole('button'));
    expect(within(backup).getByText('源可用性记录：本条仅保留来源。')).toBeInTheDocument();
    expect(within(backup).getByText('robots.txt fetch failed')).toBeInTheDocument();
  });

  it('offers no analysis for a batch that only holds titles and addresses', async () => {
    open();
    await rows('2026-06-01');
    expect(screen.getByText('这批只有标题、网址和摘要，不用分析。')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /分析/ })).not.toBeInTheDocument();
  });

  it('switches batches through the address', async () => {
    open();
    await rows('2026-06-01');
    fireEvent.click(zone().getByRole('link', { name: /2026-06-07/ }));
    expect(window.location.search).toBe('?date=2026-06-07');
    const shown = await rows('2026-06-07');
    expect(shown.map((row) => row.querySelector('p')!.textContent)).toEqual([
      '加备用号 wx_****abc。',
      '新手入口在 ****。',
    ]);
    expect(screen.queryByText('网络安全周报第 21 期')).not.toBeInTheDocument();
  });

  it('calls the demo batch simulated everywhere', async () => {
    open('/sources?date=2026-06-07');
    const [telegram, forum] = await rows('2026-06-07');
    expect(
      screen.getByRole('heading', { name: '2026-06-07 演示批次，2 条模拟内容' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('这批是编的样例，用来演示流程，不是真的采集结果。'),
    ).toBeInTheDocument();
    expect(telegram).toHaveTextContent('模拟：Telegram 格式');
    expect(forum).toHaveTextContent('模拟：论坛格式');
    fireEvent.click(within(telegram).getByRole('button'));
    expect(within(telegram).getByText('下面也是模拟的，不是真的授权记录。')).toBeInTheDocument();
  });

  it('says so when the address asks for a day without a batch', async () => {
    open('/sources?date=2025-01-01');
    expect(await screen.findByText('没有 2025-01-01 这一批，看看别的。')).toBeInTheDocument();
    expect(await rows('2026-06-01')).toHaveLength(4);
  });

  it('reports a batch that cannot be read and reads it again in place', async () => {
    answers['/api/collectors/runs/2026-06-01'] = { status: 500 };
    open();
    expect(await screen.findByText('这一批没有读出来。')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '2026-06-01 公开来源，5 条' })).toBeInTheDocument();

    answers['/api/collectors/runs/2026-06-01'] = { items: PUBLIC_ITEMS };
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await rows('2026-06-01')).toHaveLength(4);
    expect(screen.queryByText('这一批没有读出来。')).not.toBeInTheDocument();
  });

  it.each([
    ['ok_partial', 'CERT 通告 只采到一部分。'],
    ['http_error', 'CERT 通告 没连上，没有采。'],
    ['brand_new', 'CERT 通告 没采全（brand_new）。'],
  ])('puts the state %s into words', async (state, words) => {
    answers['/api/collectors/runs'] = {
      runs: [runOf('2026-05-31', { cert: state }, { itemCount: 0 })],
    };
    answers['/api/collectors/runs/2026-05-31'] = { items: [] };
    open();
    expect(await screen.findByText(words)).toBeInTheDocument();
    expect(await screen.findByText('这批没有采到内容。')).toBeInTheDocument();
  });

  it('stays usable when nothing has been collected yet', async () => {
    answers['/api/collectors/runs'] = { runs: [] };
    open();
    expect(await screen.findByRole('heading', { name: '还没有采集过' })).toBeInTheDocument();
    expect(screen.getByText('Telegram 导出')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '用样例试试' })).toHaveAttribute(
      'href',
      '/import?demo=1',
    );
    expect(screen.queryByRole('button', { name: /分析/ })).not.toBeInTheDocument();
  });
});

describe('analysis', () => {
  const start = async () =>
    fireEvent.click(await screen.findByRole('button', { name: '分析这 2 条' }));

  it('turns the picked batch into a case and opens it', async () => {
    open('/sources?date=2026-06-07');
    await start();
    expect(await screen.findByRole('heading', { name: '打开了 made' })).toBeInTheDocument();
    expect(posts.map(({ path }) => path)).toEqual(['/api/analyze/run', '/api/cases']);
    // 采集记录只留在这一页，不跟着送去分析
    expect(posts[0].body).toEqual(
      DEMO_ITEMS.map(({ content, sourceType, createdAt }) => ({ content, sourceType, createdAt })),
    );
  });

  it('can start from any day, not only the newest', async () => {
    const older = itemOf('telegram_export', '旧批次的一条');
    answers['/api/collectors/runs'] = {
      runs: [
        runOf('2026-06-02', { x_api: 'ok' }),
        runOf('2026-05-31', { telegram_export: 'ok' }),
        DEMO,
      ],
    };
    answers['/api/collectors/runs/2026-05-31'] = { items: [older] };
    answers['/api/analyze/run'] = snapshotOf([{ text: older.content }]);
    open('/sources?date=2026-05-31');
    fireEvent.click(await screen.findByRole('button', { name: '分析这 1 条' }));
    await waitFor(() => expect(posts[0]?.body).toMatchObject([{ content: '旧批次的一条' }]));
    expect(await screen.findByRole('heading', { name: '打开了 made' })).toBeInTheDocument();
  });

  it('stays here with the reason when the analysis fails, ready for another try', async () => {
    const { '/api/analyze/run': result } = answers;
    answers['/api/analyze/run'] = { status: 500 };
    open('/sources?date=2026-06-07');
    await start();
    expect(await screen.findByRole('alert')).toHaveTextContent('刚才没分析成。分析请求失败（500）');
    expect(window.location.pathname).toBe('/sources');

    answers['/api/analyze/run'] = result;
    await start();
    expect(await screen.findByRole('heading', { name: '打开了 made' })).toBeInTheDocument();
  });
});
