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

    expect(await screen.findByText('IM 授权导出 · Telegram Desktop')).toBeInTheDocument();
    expect(screen.getByText('社交平台 · X Recent Search API')).toBeInTheDocument();
    expect(screen.getByText('论坛 · 标准 RSS 订阅')).toBeInTheDocument();
    expect(screen.getByText('URLhaus 恶意 URL 公开订阅')).toBeInTheDocument();
    expect(screen.getByText('CERT 漏洞通告订阅')).toBeInTheDocument();
    expect(screen.getByText('ThreatHunter 公开研究 sitemap')).toBeInTheDocument();
    expect(screen.getByText('im')).toBeInTheDocument();
    expect(screen.getByText('social')).toBeInTheDocument();
    expect(screen.getByText('forum')).toBeInTheDocument();
    expect(screen.getAllByText('osint')).toHaveLength(3);
  });

  it('renders quantified KPI row (sources, authorized, items, ready pct)', async () => {
    renderPage();

    const kpiRow = await screen.findByLabelText('采集中心关键指标');
    expect(kpiRow).toHaveTextContent('合规情报源');
    expect(kpiRow).toHaveTextContent('6');
    expect(kpiRow).toHaveTextContent('授权采集通道');
    expect(kpiRow).toHaveTextContent('3');
    expect(kpiRow).toHaveTextContent('原始情报条目');
    expect(kpiRow).toHaveTextContent('12');
    expect(kpiRow).toHaveTextContent('情报源就绪');
    expect(kpiRow).toHaveTextContent('100%');
  });

  it('renders official-source coverage matrix with compliance boundaries', async () => {
    renderPage();

    expect(await screen.findByText('官方来源覆盖矩阵')).toBeInTheDocument();
    expect(screen.getByText('IM / Telegram')).toBeInTheDocument();
    expect(screen.getByText('Telegram 授权导出')).toBeInTheDocument();
    expect(screen.getByText('X / Twitter')).toBeInTheDocument();
    expect(screen.getByText('X 官方 API')).toBeInTheDocument();
    expect(screen.getByText('论坛')).toBeInTheDocument();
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
    expect(card).toHaveTextContent('2026-06-01');
    expect(card).toHaveTextContent('11 条');
    expect(card).toHaveTextContent('1 fallback');
    // Both Demo and batch-analysis buttons are inside the quickload card
    expect(screen.getByRole('button', { name: /Demo 可分析样本/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /一键载入到分析/ })).toBeInTheDocument();
  });

  it('renders 2026-06-01 batch with 11 items', async () => {
    renderPage();

    // Date appears twice: once in quickload CTA, once in Collapse label.
    const dateOccurrences = await screen.findAllByText(/2026-06-01/);
    expect(dateOccurrences.length).toBeGreaterThanOrEqual(2);
    // "11 条" appears in both quickload card and collapse label tags
    expect(screen.getAllByText('11 条').length).toBeGreaterThanOrEqual(1);
  });

  it('expanding a batch shows item table', async () => {
    renderPage();

    // The Collapse panel's date label is the 2nd occurrence
    // (1st is the quickload card title at top).
    const dateLabels = await screen.findAllByText(/2026-06-01/);
    expect(dateLabels.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(dateLabels[dateLabels.length - 1]);

    expect(await screen.findByText('intel-collected-20260601-3ff9cdf3')).toBeInTheDocument();
    expect(screen.getAllByText('threathunter').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('robots.txt fetch failed')).toBeInTheDocument();
  });

  it('load to analysis button calls analyze run and navigates', async () => {
    const fetchMock = vi.mocked(fetch);
    renderPage();

    // Click the "一键载入到分析" button (batch analysis, not Demo).
    await screen.findByLabelText('最近批次快捷载入');
    const loadButton = screen.getByRole('button', { name: /一键载入到分析/ });
    fireEvent.click(loadButton);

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

    const olderDateLabels = await screen.findAllByText(/2026-05-31/);
    fireEvent.click(olderDateLabels[olderDateLabels.length - 1]);
    expect(await screen.findByText('intel-collected-20260531-old')).toBeInTheDocument();

    const quickloadCard = await screen.findByLabelText('最近批次快捷载入');
    const quickloadButton = within(quickloadCard).getByRole('button', { name: /一键载入到分析/ });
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
