import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import CollectorsPage from './index';
import { useAnalysisStore } from '../../store/analysisStore';

const sourcesResponse = {
  ok: true,
  data: {
    authorized: [
      {
        key: 'telegram_export',
        label: 'IM 授权导出 · Telegram Desktop',
        category: 'im',
        module: 'backend.collectors.telegram_export',
        complianceNote: '用户授权导出 Telegram Desktop JSON；不登录、不绕过、不抓取非授权群组。',
        inputHint: 'data/imports/telegram/<授权导出文件>.json',
      },
      {
        key: 'x_api',
        label: '社交平台 · X Recent Search API',
        category: 'social',
        module: 'backend.collectors.x_api',
        complianceNote: 'X 官方 Recent Search API；bearer token 从环境读取（X_BEARER_TOKEN），不硬编码。',
        inputHint: 'ENV X_BEARER_TOKEN + 查询关键词',
      },
      {
        key: 'forum_rss',
        label: '论坛 · 标准 RSS 订阅',
        category: 'forum',
        module: 'backend.collectors.forum_rss',
        complianceNote: '标准 RSS feed + precheck_robots() 校验；不绕过 robots.txt。',
        inputHint: 'feed URL（需通过 robots.txt 校验）',
      },
    ],
    publicOsint: [
      {
        key: 'urlhaus',
        label: 'URLhaus 恶意 URL 公开订阅',
        category: 'osint',
        module: 'backend.collectors.osint_feed',
        complianceNote: 'URLhaus 公开 CSV 订阅；只取 URL 元数据 + 脱敏存储。',
        inputHint: 'URLhaus recent CSV',
      },
      {
        key: 'cert',
        label: 'CERT 漏洞通告订阅',
        category: 'osint',
        module: 'backend.collectors.osint_feed',
        complianceNote: 'CERT 公开通告；只保留标题与摘要。',
        inputHint: 'CERT advisory feed',
      },
      {
        key: 'threathunter',
        label: 'ThreatHunter 公开研究 sitemap',
        category: 'osint',
        module: 'backend.collectors.sitemap',
        complianceNote: '公开 sitemap.xml；只记录元数据可达性，不抓取正文。',
        inputHint: 'https://www.threathunter.cn/sitemap.xml',
      },
    ],
  },
};

const runsResponse = {
  ok: true,
  data: {
    runs: [
      {
        date: '2026-06-01',
        itemCount: 11,
        fallbackCount: 1,
        sources: { threathunter: 'ok_fallback', urlhaus: 'ok', cert: 'ok' },
        durationMs: 10797,
        generatedAt: '2026-06-01T07:50:20.288997Z',
      },
      {
        date: '2026-05-31',
        itemCount: 1,
        fallbackCount: 0,
        sources: { cert: 'ok' },
        durationMs: 240,
        generatedAt: '2026-05-31T08:00:00.000000Z',
      },
    ],
  },
};

const runDetailResponse = {
  ok: true,
  data: {
    date: '2026-06-01',
    generatedAt: '2026-06-01T07:50:20.288997Z',
    items: [
      {
        id: 'intel-collected-20260601-3ff9cdf3',
        content: '威胁猎人公开研究报告源可用性记录：**** 公开声明 sitemap。',
        sourceType: 'desensitized',
        createdAt: '2026-06-01T07:50:11.267971Z',
        collection: {
          sourcePlatform: 'threathunter',
          sourceUrlMasked: 'threathunter.cn/sitemap.xml/<3ff9cdf3cdd7>',
          collectedAt: '2026-06-01T07:50:11.267971Z',
          collectorMethod: 'sitemap',
          complianceRef: 'robots.txt fetch failed',
          licenseNote: '仅记录公开 sitemap 元数据可达性；未抓取正文',
        },
      },
    ],
  },
};

const olderRunDetailResponse = {
  ok: true,
  data: {
    date: '2026-05-31',
    generatedAt: '2026-05-31T08:00:00.000000Z',
    items: [
      {
        id: 'intel-collected-20260531-old',
        content: '旧批次样本，不应被顶部最近批次按钮载入。',
        sourceType: 'desensitized',
        createdAt: '2026-05-31T08:00:00.000000Z',
        collection: {
          sourcePlatform: 'cert',
          sourceUrlMasked: 'cert.org.cn/<old>',
          collectedAt: '2026-05-31T08:00:00.000000Z',
          collectorMethod: 'html_index',
          complianceRef: 'robots.txt ok',
          licenseNote: '政府公开通告',
        },
      },
    ],
  },
};

const analyzeResponse = {
  ok: true,
  data: {
    cleanIntels: [],
    entities: [],
    relations: [],
    riskFindings: [],
    evidenceItems: [],
    agentSteps: [],
    report: null,
  },
};

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="current-path">{location.pathname}</span>;
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/collectors']}>
      <CollectorsPage />
      <LocationProbe />
    </MemoryRouter>,
  );
}

function mockFetch() {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/api/collectors/sources')) {
      return Response.json(sourcesResponse);
    }
    if (url.endsWith('/api/collectors/runs')) {
      return Response.json(runsResponse);
    }
    if (url.endsWith('/api/collectors/runs/2026-06-01')) {
      return Response.json(runDetailResponse);
    }
    if (url.endsWith('/api/collectors/runs/2026-05-31')) {
      return Response.json(olderRunDetailResponse);
    }
    if (url.endsWith('/api/analyze/run') && init?.method === 'POST') {
      return Response.json(analyzeResponse);
    }
    return Response.json({ ok: false }, { status: 404 });
  });
}

describe('CollectorsPage', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', mockFetch());
    useAnalysisStore.setState({ lastResult: null, lastInput: null, error: null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders three authorized channels with category tags', async () => {
    renderPage();

    const authorized = within(await screen.findByRole('table', { name: '授权采集通道' }));
    expect(authorized.getByText('IM 授权导出，Telegram Desktop')).toBeInTheDocument();
    expect(authorized.getByText('社交平台，X Recent Search API')).toBeInTheDocument();
    expect(authorized.getByText('论坛，标准 RSS 订阅')).toBeInTheDocument();
    expect(authorized.getByText('IM')).toBeInTheDocument();
    expect(authorized.getByText('社交')).toBeInTheDocument();
    expect(authorized.getByText('论坛')).toBeInTheDocument();
    expect(authorized.getByText('backend.collectors.telegram_export')).toBeInTheDocument();
    expect(authorized.getByText('data/imports/telegram/<授权导出文件>.json')).toBeInTheDocument();

    const publicOsint = within(screen.getByRole('table', { name: '公开 OSINT 兜底通道' }));
    expect(publicOsint.getByText('URLhaus 恶意 URL 公开订阅')).toBeInTheDocument();
    expect(publicOsint.getByText('CERT 漏洞通告订阅')).toBeInTheDocument();
    expect(publicOsint.getByText('ThreatHunter 公开研究 sitemap')).toBeInTheDocument();
    expect(publicOsint.getAllByText('OSINT')).toHaveLength(3);
  });

  it('renders quantified KPI row (sources, authorized, items, ready pct)', async () => {
    renderPage();

    await screen.findByRole('table', { name: '授权采集通道' });
    const header = screen.getByRole('heading', { level: 1, name: '采集中心' }).closest('header')!;
    expect(within(header).getAllByRole('listitem').map((el) => el.textContent)).toEqual([
      '6个合规情报源',
      '3条授权采集通道',
      '12条原始情报',
      '75%情报源就绪',
    ]);
    expect(header).toHaveTextContent('3 类授权通道，3 类公开来源');
  });

  it('shows no invented numbers and offers a reload when the backend is down', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({}, { status: 502 })));
    renderPage();

    expect(await screen.findByText('请求失败: 502')).toBeInTheDocument();
    const header = screen.getByRole('heading', { level: 1 }).closest('header')!;
    expect(header).not.toHaveTextContent(/\d/);

    vi.stubGlobal('fetch', mockFetch());
    fireEvent.click(screen.getByRole('button', { name: '重新加载' }));
    expect(await screen.findByRole('table', { name: '授权采集通道' })).toBeInTheDocument();
    expect(screen.queryByText('请求失败: 502')).not.toBeInTheDocument();
  });

  it('stays usable when nothing has been collected yet', async () => {
    const base = mockFetch();
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => (
      String(input).endsWith('/api/collectors/runs') ? Response.json({ ok: true, data: { runs: [] } }) : base(input, init)
    )));
    renderPage();

    expect(await screen.findByText('暂无采集批次')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '分析最近一批' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '跑一遍样例' }));
    await waitFor(() => expect(screen.getByTestId('current-path')).toHaveTextContent('/dashboard'));
    expect(useAnalysisStore.getState().lastInput).toHaveLength(6);
  });

  it('renders official-source coverage matrix with compliance boundaries', async () => {
    renderPage();

    await screen.findByRole('table', { name: '授权采集通道' });
    const coverage = within(screen.getByRole('table', { name: '官方来源覆盖矩阵' }));
    expect(coverage.getByText('IM / Telegram')).toBeInTheDocument();
    expect(screen.getByText('Telegram 授权导出')).toBeInTheDocument();
    expect(screen.getByText('X / Twitter')).toBeInTheDocument();
    expect(screen.getByText('X 官方 API')).toBeInTheDocument();
    expect(coverage.getByText('论坛')).toBeInTheDocument();
    expect(screen.getByText('RSS + robots 预检')).toBeInTheDocument();
    expect(screen.getByText('公众号')).toBeInTheDocument();
    expect(screen.getByText('ThreatHunter 公开资料替代')).toBeInTheDocument();
    expect(screen.getByText('贴吧 / 短视频 / 二手平台')).toBeInTheDocument();
    expect(screen.getByText('API / 授权导入预留')).toBeInTheDocument();
    expect(screen.getAllByText('已实现')).toHaveLength(3);
    expect(screen.getByText('部分覆盖')).toBeInTheDocument();
    expect(screen.getByText('未直接接入')).toBeInTheDocument();
    expect(screen.getByText('不绕过平台权限，只处理授权或公开元数据。')).toBeInTheDocument();
  });

  it('exposes a top-level quickload CTA for the most recent batch', async () => {
    renderPage();

    const card = await screen.findByLabelText('最近批次快捷载入');
    expect(await within(card).findByText('2026-06-01')).toBeInTheDocument();
    expect(card).toHaveTextContent('11 条');
    expect(card).toHaveTextContent('1 条备用样本');
    expect(card).toHaveTextContent('OSINT，元数据');
    // Both the sample and the batch-analysis buttons are inside the quickload card
    expect(within(card).getByRole('button', { name: '跑一遍样例' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: '分析最近一批' })).toBeInTheDocument();
  });

  it('renders 2026-06-01 batch with 11 items', async () => {
    renderPage();

    const row = await screen.findByRole('button', { name: /2026-06-01/ });
    expect(row).toHaveTextContent('11 条，1 条备用样本');
    expect(row).toHaveTextContent('threathunter 用了备用样本');
    expect(row).not.toHaveTextContent('ok_fallback');
    fireEvent.click(row);
    expect(await screen.findByText(/threathunter: ok_fallback/)).toBeInTheDocument();
    expect(row).toHaveTextContent('用时 10.8 s');
  });

  it('expanding a batch shows item table', async () => {
    renderPage();

    const row = await screen.findByRole('button', { name: /2026-06-01/ });
    expect(row).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(row);

    const items = within(await screen.findByRole('table', { name: '2026-06-01 批次的 1 条情报' }));
    expect(items.getByText('intel-collected-20260601-3ff9cdf3')).toBeInTheDocument();
    expect(items.getByText('threathunter')).toBeInTheDocument();
    expect(items.getByText('threathunter.cn/sitemap.xml/<3ff9cdf3cdd7>')).toBeInTheDocument();
    expect(items.getByText('robots.txt fetch failed')).toBeInTheDocument();
    expect(items.getByText('仅记录公开 sitemap 元数据可达性；未抓取正文')).toBeInTheDocument();
    expect(row).toHaveAttribute('aria-expanded', 'true');

    // 一次只展开一批，再点一下收起
    fireEvent.click(screen.getByRole('button', { name: /2026-05-31/ }));
    expect(await screen.findByText('intel-collected-20260531-old')).toBeInTheDocument();
    expect(row).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByRole('button', { name: /2026-05-31/ }));
    expect(screen.queryByText('intel-collected-20260531-old')).not.toBeInTheDocument();
  });

  it('reports a batch that fails to open and retries it in place', async () => {
    const base = mockFetch();
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => (
      String(input).endsWith('/runs/2026-06-01') ? Response.json({}, { status: 500 }) : base(input, init)
    )));
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /2026-06-01/ }));
    expect(await screen.findByText('请求失败: 500')).toBeInTheDocument();

    vi.stubGlobal('fetch', base);
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    expect(await screen.findByText('intel-collected-20260601-3ff9cdf3')).toBeInTheDocument();
  });

  it('analyzes the opened batch, not the latest one', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /2026-05-31/ }));
    await screen.findByText('intel-collected-20260531-old');
    fireEvent.click(screen.getByRole('button', { name: '分析这一批' }));

    await waitFor(() => expect(screen.getByTestId('current-path')).toHaveTextContent('/dashboard'));
    expect(useAnalysisStore.getState().lastInput?.[0].content).toBe('旧批次样本，不应被顶部最近批次按钮载入。');
  });

  it('keeps the visitor on the page with the reason when the analysis fails', async () => {
    const base = mockFetch();
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => (
      init?.method === 'POST' ? Response.json({}, { status: 500 }) : base(input, init)
    )));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: '分析最近一批' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('分析请求失败（500）');
    expect(screen.getByTestId('current-path')).toHaveTextContent('/collectors');
    expect(screen.getByRole('button', { name: '分析最近一批' })).toBeEnabled();
  });

  it('load to analysis button calls analyze run and navigates', async () => {
    const fetchMock = vi.mocked(fetch);
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: '分析最近一批' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/analyze\/run$/),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify([
            {
              content: '威胁猎人公开研究报告源可用性记录：**** 公开声明 sitemap。',
              sourceType: 'desensitized',
              createdAt: '2026-06-01T07:50:11.267971Z',
            },
          ]),
        }),
      );
    });
    await waitFor(() => {
      expect(screen.getByTestId('current-path')).toHaveTextContent('/dashboard');
    });
    expect(useAnalysisStore.getState().lastInput?.[0]).not.toHaveProperty('_collection');
  });

  it('top-level quickload always loads the most recent batch after another batch was selected', async () => {
    const fetchMock = vi.mocked(fetch);
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: /2026-05-31/ }));
    expect(await screen.findByText('intel-collected-20260531-old')).toBeInTheDocument();

    const quickloadCard = await screen.findByLabelText('最近批次快捷载入');
    const quickloadButton = within(quickloadCard).getByRole('button', { name: '分析最近一批' });
    fireEvent.click(quickloadButton);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/analyze\/run$/),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify([
            {
              content: '威胁猎人公开研究报告源可用性记录：**** 公开声明 sitemap。',
              sourceType: 'desensitized',
              createdAt: '2026-06-01T07:50:11.267971Z',
            },
          ]),
        }),
      );
    });
  });
});
