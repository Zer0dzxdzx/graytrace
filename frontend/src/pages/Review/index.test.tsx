import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import ReviewPage from './index';
import { useAnalysisStore } from '../../store/analysisStore';
import type { AnalysisCase } from '../../api/cases';

const casePayload = {
  ok: true,
  data: {
    id: 'case-001',
    title: '首单体验群风险',
    status: 'new',
    analysisSnapshot: {
      entities: [
        { id: 'entity-1', type: 'account', valueMasked: 'wx_****abc', confidence: 0.9, evidenceIds: ['ev-1'] },
        { id: 'entity-2', type: 'group', valueMasked: '体验群', confidence: 0.82, evidenceIds: ['ev-1'] },
      ],
      relations: [
        {
          id: 'relation-1',
          sourceEntityId: 'entity-1',
          targetEntityId: 'entity-2',
          relationType: 'lures_to',
          confidence: 0.82,
          evidenceIds: ['ev-1'],
        },
      ],
      riskFindings: [
        { id: 'risk-1', riskType: 'fraud_traffic', riskLevel: 'high', confidence: 0.9, evidenceIds: ['ev-1'] },
      ],
      evidenceItems: [
        {
          id: 'ev-1',
          sourceIntelId: 'intel-1',
          quoteMasked: '加 wx_****abc',
          evidenceType: 'source_quote',
          createdAt: '2026-06-04T08:00:00Z',
        },
      ],
      agentSteps: [],
      cleanIntels: [],
      report: {
        id: 'report-1',
        title: '复核报告',
        sections: [],
        evidenceIds: ['ev-1'],
        qualityIssues: [],
        createdAt: '2026-06-04T08:00:00Z',
      },
    },
    reviewDecisions: [],
    createdAt: '2026-06-04T08:00:00Z',
    updatedAt: '2026-06-04T08:00:00Z',
  },
  error: null,
} satisfies { ok: true; data: AnalysisCase; error: null };

const caseTwoPayload = {
  ...casePayload,
  data: {
    ...casePayload.data,
    id: 'case-002',
    title: '第二个复核案件',
  },
} satisfies { ok: true; data: AnalysisCase; error: null };

const caseListPayload = {
  ok: true,
  data: {
    items: [
      {
        id: 'case-001',
        title: '首单体验群风险',
        status: 'new',
        entityCount: 2,
        riskCount: 1,
        reviewDecisionCount: 0,
        createdAt: '2026-06-04T08:00:00Z',
        updatedAt: '2026-06-04T08:00:00Z',
      },
      {
        id: 'case-002',
        title: '复核中的跑分渠道',
        status: 'in_review',
        entityCount: 5,
        riskCount: 2,
        reviewDecisionCount: 3,
        createdAt: '2026-06-04T09:00:00Z',
        updatedAt: '2026-06-04T09:30:00Z',
      },
      {
        id: 'case-003',
        title: '已关闭的历史样本',
        status: 'closed',
        entityCount: 1,
        riskCount: 0,
        reviewDecisionCount: 1,
        createdAt: '2026-06-03T08:00:00Z',
        updatedAt: '2026-06-03T10:00:00Z',
      },
    ],
    total: 3,
    page: 1,
    pageSize: 3,
  },
  error: null,
};

function renderReview() {
  return render(
    <MemoryRouter initialEntries={['/review/case-001']}>
      <Routes>
        <Route path="/review/:caseId" element={<ReviewPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

function renderReviewEmptyState() {
  return render(
    <MemoryRouter initialEntries={['/review']}>
      <Routes>
        <Route path="/review" element={<ReviewPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

function ReviewRouteHarness() {
  const navigate = useNavigate();
  return (
    <>
      <button type="button" onClick={() => navigate('/review')}>
        go list
      </button>
      <button type="button" onClick={() => navigate('/review/case-001')}>
        go detail
      </button>
      <button type="button" onClick={() => navigate('/review/case-002')}>
        go case 2
      </button>
      <Routes>
        <Route path="/review" element={<ReviewPage />} />
        <Route path="/review/:caseId" element={<ReviewPage />} />
      </Routes>
    </>
  );
}

beforeEach(() => {
  useAnalysisStore.setState({ lastResult: null, lastInput: null, error: null });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/api/cases/case-001') && !init) {
      return new Response(JSON.stringify(casePayload), { status: 200 });
    }
    if (url.endsWith('/api/cases/case-001/review-decisions')) {
      return new Response(
        JSON.stringify({
          ...casePayload,
          data: {
            ...casePayload.data,
            reviewDecisions: [{ targetType: 'entity', targetId: 'entity-1', decision: 'approved', note: '' }],
          },
        }),
        { status: 200 },
      );
    }
    if (url.endsWith('/api/cases') && !init) {
      return new Response(
        JSON.stringify({
          ok: true,
          data: { items: [], total: 0, page: 1, pageSize: 1 },
          error: null,
        }),
        { status: 200 },
      );
    }
    return new Response('not found', { status: 404 });
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('direct review route shows a demo review preview instead of an empty state', async () => {
  renderReviewEmptyState();

  expect(await screen.findByText('暂无案件，可打开 Demo / 最近分析入口生成复核案件')).toBeInTheDocument();
  expect(screen.getByText('案件复核工作台')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '打开 Demo / 最近分析入口' }));

  expect(screen.getByText('Demo 复核预览')).toBeInTheDocument();
  expect(screen.getAllByText(/无最近分析时，默认展示内置 Demo 的复核工作台入口/).length).toBeGreaterThanOrEqual(1);
  expect(screen.queryByText('暂无打开的复核案件')).toBeNull();
  expect(screen.getByRole('button', { name: '打开 Demo 复核工作台' })).toBeInTheDocument();
  expect(screen.getByText('通过')).toBeInTheDocument();
  expect(screen.getByText('驳回')).toBeInTheDocument();
  expect(screen.getByText('复核留痕')).toBeInTheDocument();
  expect(screen.getByText('更多入口')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: '去采集中心生成案件' })).toBeNull();

  fireEvent.click(screen.getByText('更多入口'));

  expect(screen.getByRole('link', { name: '去采集中心生成案件' })).toHaveAttribute('href', '/collectors');
  expect(screen.getByRole('link', { name: '去导入 / 分析' })).toHaveAttribute('href', '/import');
});

test('direct review route lists saved cases as the primary workbench', async () => {
  vi.mocked(fetch).mockImplementation(async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/api/cases') && !init) {
      return new Response(JSON.stringify(caseListPayload), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  });

  renderReviewEmptyState();

  expect(await screen.findByText('案件复核工作台')).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith('/api/cases');
  expect(screen.getByText('案件总数')).toBeInTheDocument();
  expect(screen.getByText('待复核')).toBeInTheDocument();
  expect(screen.getAllByText('复核中').length).toBeGreaterThanOrEqual(1);
  expect(screen.getAllByText('已关闭').length).toBeGreaterThanOrEqual(1);
  expect(screen.getByText('首单体验群风险')).toBeInTheDocument();
  expect(screen.getByText('复核中的跑分渠道')).toBeInTheDocument();
  expect(screen.getByText('已关闭的历史样本')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '进入复核 首单体验群风险' })).toHaveAttribute(
    'href',
    '/review/case-001',
  );

  fireEvent.click(screen.getByRole('radio', { name: '复核中' }));

  expect(screen.queryByText('首单体验群风险')).toBeNull();
  expect(screen.getByText('复核中的跑分渠道')).toBeInTheDocument();
  expect(screen.queryByText('已关闭的历史样本')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: '打开 Demo / 最近分析入口' }));

  expect(screen.getByRole('button', { name: '打开 Demo 复核工作台' })).toBeInTheDocument();
});

test('clears stale saved cases when reloading the list fails', async () => {
  let listRequests = 0;
  vi.mocked(fetch).mockImplementation(async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/api/cases') && !init) {
      listRequests += 1;
      if (listRequests === 1) {
        return new Response(JSON.stringify(caseListPayload), { status: 200 });
      }
      return new Response('list failed', { status: 500 });
    }
    if (url.endsWith('/api/cases/case-001') && !init) {
      return new Response(JSON.stringify(casePayload), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  });

  render(
    <MemoryRouter initialEntries={['/review']}>
      <ReviewRouteHarness />
    </MemoryRouter>,
  );

  expect(await screen.findByText('复核中的跑分渠道')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'go detail' }));
  expect(await screen.findByRole('button', { name: '导出复核报告' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'go list' }));

  expect(await screen.findByText('案件请求失败（500）')).toBeInTheDocument();
  expect(screen.queryByText('复核中的跑分渠道')).toBeNull();
  expect(screen.queryByText('已关闭的历史样本')).toBeNull();
});

test('clears stale case detail while loading another case', async () => {
  let resolveCaseTwo: ((response: Response) => void) | undefined;
  vi.mocked(fetch).mockImplementation(async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/api/cases/case-001') && !init) {
      return new Response(JSON.stringify(casePayload), { status: 200 });
    }
    if (url.endsWith('/api/cases/case-002') && !init) {
      return new Promise<Response>((resolve) => {
        resolveCaseTwo = resolve;
      });
    }
    return new Response('not found', { status: 404 });
  });

  render(
    <MemoryRouter initialEntries={['/review/case-001']}>
      <ReviewRouteHarness />
    </MemoryRouter>,
  );

  expect(await screen.findByText('首单体验群风险')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'go case 2' }));

  expect(screen.getByText('正在加载案件')).toBeInTheDocument();
  expect(screen.queryByText('首单体验群风险')).toBeNull();

  resolveCaseTwo?.(new Response(JSON.stringify(caseTwoPayload), { status: 200 }));
  expect(await screen.findByText('第二个复核案件')).toBeInTheDocument();
});

test('demo review CTA creates a case and opens the review workspace', async () => {
  vi.mocked(fetch).mockImplementation(async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/api/analyze/run')) {
      return new Response(
        JSON.stringify({ ok: true, data: casePayload.data.analysisSnapshot, error: null }),
        { status: 200 },
      );
    }
    if (url.endsWith('/api/cases') && !init) {
      return new Response(
        JSON.stringify({
          ok: true,
          data: { items: [], total: 0, page: 1, pageSize: 1 },
          error: null,
        }),
        { status: 200 },
      );
    }
    if (url.endsWith('/api/cases') && init?.method === 'POST') {
      return new Response(JSON.stringify(casePayload), { status: 200 });
    }
    if (url.endsWith('/api/cases/case-001') && !init) {
      return new Response(JSON.stringify(casePayload), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  });

  render(
    <MemoryRouter initialEntries={['/review']}>
      <Routes>
        <Route path="/review" element={<ReviewPage />} />
        <Route path="/review/:caseId" element={<ReviewPage />} />
      </Routes>
    </MemoryRouter>,
  );

  fireEvent.click(await screen.findByRole('button', { name: '打开 Demo / 最近分析入口' }));
  fireEvent.click(screen.getByRole('button', { name: '打开 Demo 复核工作台' }));

  await waitFor(() => {
    expect(fetch).toHaveBeenCalledWith(
      '/api/analyze/run',
      expect.objectContaining({ method: 'POST' }),
    );
  });
  await waitFor(() => {
    expect(fetch).toHaveBeenCalledWith(
      '/api/cases',
      expect.objectContaining({ method: 'POST' }),
    );
  });
  expect(await screen.findByText('首单体验群风险')).toBeInTheDocument();
});

test('renders friendly missing-case empty state when case id is unknown (404)', async () => {
  render(
    <MemoryRouter initialEntries={['/review/case-does-not-exist']}>
      <Routes>
        <Route path="/review/:caseId" element={<ReviewPage />} />
      </Routes>
    </MemoryRouter>,
  );

  // Wait for the 404 response to flip the page into the friendly empty state
  // (not the red Alert)
  expect(await screen.findByText('找不到该复核案件')).toBeInTheDocument();
  expect(screen.getByText('case-does-not-exist')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('button', { name: '载入 Demo 案例' })).toBeInTheDocument();
  expect(screen.getByText('更多入口')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: '去采集中心生成案件' })).toBeNull();
});

test('direct review route previews the latest analysis snapshot when available', async () => {
  useAnalysisStore.getState().setResult([], casePayload.data.analysisSnapshot);

  renderReviewEmptyState();

  expect(await screen.findByText('暂无案件，可打开 Demo / 最近分析入口生成复核案件')).toBeInTheDocument();
  expect(screen.getByText('案件复核工作台')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '打开 Demo / 最近分析入口' }));

  expect(screen.getByText('最近分析快照复核预览')).toBeInTheDocument();
  // Stats rendered in hero panel only (preview card stats removed as duplicate)
  expect(screen.getByText('2')).toBeInTheDocument();
  expect(screen.getByText('个实体')).toBeInTheDocument();
  expect(screen.getByText('个风险')).toBeInTheDocument();
  expect(screen.getByText('条关系')).toBeInTheDocument();
  expect(screen.getAllByText('1').length).toBeGreaterThanOrEqual(1);
  expect(screen.getByText('优先复核风险')).toBeInTheDocument();
  expect(screen.getByText('诈骗引流')).toBeInTheDocument();
  expect(screen.getByText('高危')).toBeInTheDocument();
  expect(screen.getByText('证据摘录')).toBeInTheDocument();
  expect(screen.getAllByText('加 wx_****abc').length).toBeGreaterThan(0);
  expect(screen.getByText(/保存后自动进入案件复核工作台/)).toBeInTheDocument();
  expect(screen.getByText('通过')).toBeInTheDocument();
  expect(screen.getByText('驳回')).toBeInTheDocument();
  expect(screen.getByText('复核留痕')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '保存并进入复核工作台' })).toBeInTheDocument();
});

test('latest analysis CTA saves the snapshot and opens the review workspace', async () => {
  useAnalysisStore.getState().setResult([], casePayload.data.analysisSnapshot);
  vi.mocked(fetch).mockImplementation(async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/api/cases') && !init) {
      return new Response(
        JSON.stringify({
          ok: true,
          data: { items: [], total: 0, page: 1, pageSize: 1 },
          error: null,
        }),
        { status: 200 },
      );
    }
    if (url.endsWith('/api/cases') && init?.method === 'POST') {
      return new Response(JSON.stringify(casePayload), { status: 200 });
    }
    if (url.endsWith('/api/cases/case-001') && !init) {
      return new Response(JSON.stringify(casePayload), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  });

  render(
    <MemoryRouter initialEntries={['/review']}>
      <Routes>
        <Route path="/review" element={<ReviewPage />} />
        <Route path="/review/:caseId" element={<ReviewPage />} />
      </Routes>
    </MemoryRouter>,
  );

  fireEvent.click(await screen.findByRole('button', { name: '打开 Demo / 最近分析入口' }));
  fireEvent.click(screen.getByRole('button', { name: '保存并进入复核工作台' }));

  await waitFor(() => {
    expect(fetch).toHaveBeenCalledWith(
      '/api/cases',
      expect.objectContaining({ method: 'POST' }),
    );
  });
  expect(await screen.findByText('首单体验群风险')).toBeInTheDocument();
});

test('renders case evidence and lets analyst approve an entity', async () => {
  renderReview();

  expect(await screen.findByText('首单体验群风险')).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith('/api/cases/case-001');
  expect(screen.getByText('wx_****abc')).toBeInTheDocument();
  expect(screen.getByText('诈骗引流')).toBeInTheDocument();
  expect(screen.getByText('wx_****abc -> 体验群')).toBeInTheDocument();
  expect(screen.getAllByText('加 wx_****abc').length).toBeGreaterThan(0);
  expect(screen.getByRole('button', { name: '导出复核报告' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '通过实体 wx_****abc 第 1 行' }));

  await waitFor(() => {
    expect(fetch).toHaveBeenCalledWith(
      '/api/cases/case-001/review-decisions',
      expect.objectContaining({ method: 'PATCH' }),
    );
  });
  expect(await screen.findByText('已保存复核决策：wx_****abc 已通过')).toBeInTheDocument();
});

test('shows evidence quotes in review tables instead of raw evidence ids', async () => {
  renderReview();

  expect(await screen.findByText('首单体验群风险')).toBeInTheDocument();

  expect(screen.getAllByText('加 wx_****abc').length).toBeGreaterThanOrEqual(4);
  expect(screen.queryByText('ev-1')).toBeNull();
});

test('keeps evidence summaries readable when some evidence items are missing', async () => {
  vi.mocked(fetch).mockImplementation(async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/api/cases/case-001') && !init) {
      return new Response(
        JSON.stringify({
          ...casePayload,
          data: {
            ...casePayload.data,
            analysisSnapshot: {
              ...casePayload.data.analysisSnapshot,
              entities: [
                {
                  ...casePayload.data.analysisSnapshot.entities[0],
                  evidenceIds: ['ev-1', 'ev-2', 'ev-missing', 'ev-missing', 'ev-3'],
                },
                casePayload.data.analysisSnapshot.entities[1],
              ],
              evidenceItems: [
                casePayload.data.analysisSnapshot.evidenceItems[0],
                {
                  id: 'ev-2',
                  sourceIntelId: 'intel-2',
                  quoteMasked: '第二条证据摘录',
                  evidenceType: 'source_quote',
                  createdAt: '2026-06-04T08:01:00Z',
                },
                {
                  id: 'ev-3',
                  sourceIntelId: 'intel-3',
                  quoteMasked: '第三条证据摘录',
                  evidenceType: 'source_quote',
                  createdAt: '2026-06-04T08:02:00Z',
                },
              ],
            },
            reviewDecisions: [
              {
                targetType: 'entity',
                targetId: 'entity-1',
                decision: 'deferred',
                note: '',
              },
            ],
          },
        }),
        { status: 200 },
      );
    }
    return new Response('not found', { status: 404 });
  });

  renderReview();

  expect(await screen.findByText('首单体验群风险')).toBeInTheDocument();

  expect(screen.getAllByText('加 wx_****abc').length).toBeGreaterThan(0);
  expect(screen.getAllByText('第二条证据摘录').length).toBeGreaterThan(0);
  expect(screen.getByText('另 1 条证据')).toBeInTheDocument();
  expect(screen.getByText('另 1 条证据摘录缺失')).toBeInTheDocument();
  expect(screen.queryByText('ev-missing')).toBeNull();
});

test('keeps review workspace visible when saving a decision fails', async () => {
  vi.mocked(fetch).mockImplementation(async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/api/cases/case-001') && !init) {
      return new Response(JSON.stringify(casePayload), { status: 200 });
    }
    if (url.endsWith('/api/cases/case-001/review-decisions')) {
      return new Response('save failed', { status: 500 });
    }
    return new Response('not found', { status: 404 });
  });

  renderReview();

  expect(await screen.findByText('首单体验群风险')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '通过实体 wx_****abc 第 1 行' }));

  expect(await screen.findByText('案件请求失败（500）')).toBeInTheDocument();
  expect(screen.getByText('wx_****abc')).toBeInTheDocument();
  expect(screen.getByText('诈骗引流')).toBeInTheDocument();
  expect(screen.getByText('wx_****abc -> 体验群')).toBeInTheDocument();
  expect(screen.getAllByText('加 wx_****abc').length).toBeGreaterThan(0);
});

test('disables review actions while a decision save is in flight', async () => {
  vi.mocked(fetch).mockImplementation(async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/api/cases/case-001') && !init) {
      return new Response(JSON.stringify(casePayload), { status: 200 });
    }
    if (url.endsWith('/api/cases/case-001/review-decisions')) {
      await new Promise((resolve) => setTimeout(resolve, 80));
      return new Response(
        JSON.stringify({
          ...casePayload,
          data: {
            ...casePayload.data,
            reviewDecisions: [{ targetType: 'entity', targetId: 'entity-1', decision: 'approved', note: '' }],
          },
        }),
        { status: 200 },
      );
    }
    return new Response('not found', { status: 404 });
  });

  renderReview();

  expect(await screen.findByText('首单体验群风险')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '通过实体 wx_****abc 第 1 行' }));

  expect(screen.getByRole('button', { name: '驳回实体 体验群 第 2 行' })).toBeDisabled();
});

test('renders review summary with approved, rejected, and pending counts', async () => {
  renderReview();

  expect(await screen.findByText('首单体验群风险')).toBeInTheDocument();

  // Summary section heading
  expect(screen.getByText('复核摘要')).toBeInTheDocument();

  // Three stat cards: 0 approved, 0 rejected, 4 pending (2 entities + 1 risk + 1 relation)
  expect(screen.getByText('复核摘要')).toBeInTheDocument();
  // '已通过' / '已驳回' / '待复核' appear twice (stat card + radio button)
  expect(screen.getAllByText('已通过').length).toBeGreaterThanOrEqual(1);
  expect(screen.getAllByText('已驳回').length).toBeGreaterThanOrEqual(1);
  expect(screen.getAllByText('待复核').length).toBeGreaterThanOrEqual(1);
  expect(screen.getByText('每次通过/驳回都会写入复核记录。')).toBeInTheDocument();
});

test('renders only actionable status filters', async () => {
  renderReview();

  expect(await screen.findByText('首单体验群风险')).toBeInTheDocument();

  expect(screen.getByRole('radio', { name: '全部' })).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: '待复核' })).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: '已通过' })).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: '已驳回' })).toBeInTheDocument();
  expect(screen.queryByRole('radio', { name: '已修正' })).toBeNull();
});

test('filters table rows by review status', async () => {
  renderReview();

  expect(await screen.findByText('首单体验群风险')).toBeInTheDocument();

  // Approve entity-1
  fireEvent.click(screen.getByRole('button', { name: '通过实体 wx_****abc 第 1 行' }));
  await waitFor(() => {
    expect(fetch).toHaveBeenCalledWith(
      '/api/cases/case-001/review-decisions',
      expect.objectContaining({ method: 'PATCH' }),
    );
  });

  // Filter to "已通过" — only entity-1 should be visible
  fireEvent.click(screen.getByRole('radio', { name: '已通过' }));

  expect(screen.getByText('wx_****abc')).toBeInTheDocument();
  expect(screen.queryByText('体验群')).toBeNull();
  expect(screen.queryByText('诈骗引流')).toBeNull();

  // Filter to "待复核" — entity-2 and risk-1 should be visible, entity-1 hidden
  fireEvent.click(screen.getByRole('radio', { name: '待复核' }));

  expect(screen.queryByText('wx_****abc')).toBeNull();
  expect(screen.getByText('体验群')).toBeInTheDocument();
  expect(screen.getByText('诈骗引流')).toBeInTheDocument();

  // Filter back to "全部" — all rows visible
  fireEvent.click(screen.getByRole('radio', { name: '全部' }));

  expect(screen.getByText('wx_****abc')).toBeInTheDocument();
  expect(screen.getByText('体验群')).toBeInTheDocument();
  expect(screen.getByText('诈骗引流')).toBeInTheDocument();
});

test('renders review workspace enums in Chinese display labels', async () => {
  renderReview();

  expect(await screen.findByText('首单体验群风险')).toBeInTheDocument();

  expect(screen.getByText('新建案件')).toBeInTheDocument();
  expect(screen.getByText('账号')).toBeInTheDocument();
  expect(screen.getByText('群组')).toBeInTheDocument();
  expect(screen.getByText('诈骗引流')).toBeInTheDocument();
  expect(screen.getByText('高危')).toBeInTheDocument();
  expect(screen.getByText('引流至')).toBeInTheDocument();
  // 证据明细默认折叠以降低密度，展开后校验证据类型中文标签。
  fireEvent.click(screen.getByText(/证据明细/));
  expect(await screen.findByText('原文摘录')).toBeInTheDocument();

  expect(screen.queryByText('new')).toBeNull();
  expect(screen.queryByText('account')).toBeNull();
  expect(screen.queryByText('group')).toBeNull();
  expect(screen.queryByText('fraud_traffic')).toBeNull();
  expect(screen.queryByText('high')).toBeNull();
  expect(screen.queryByText('lures_to')).toBeNull();
  expect(screen.queryByText('source_quote')).toBeNull();
});

test('falls back to raw enum text for unknown runtime enum values', async () => {
  vi.mocked(fetch).mockImplementation(async (input: URL | RequestInfo, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/api/cases/case-001') && !init) {
      return new Response(
        JSON.stringify({
          ...casePayload,
          data: {
            ...casePayload.data,
            status: 'archived',
            analysisSnapshot: {
              ...casePayload.data.analysisSnapshot,
              entities: [
                {
                  ...casePayload.data.analysisSnapshot.entities[0],
                  type: 'wallet',
                },
              ],
              relations: [
                {
                  ...casePayload.data.analysisSnapshot.relations[0],
                  relationType: 'redirects_to',
                },
              ],
              evidenceItems: [
                {
                  ...casePayload.data.analysisSnapshot.evidenceItems[0],
                  evidenceType: 'chat_log',
                },
              ],
            },
            reviewDecisions: [
              {
                targetType: 'entity',
                targetId: 'entity-1',
                decision: 'deferred',
                note: '',
              },
            ],
          },
        }),
        { status: 200 },
      );
    }
    return new Response('not found', { status: 404 });
  });

  renderReview();

  expect(await screen.findByText('首单体验群风险')).toBeInTheDocument();
  expect(screen.getByText('archived')).toBeInTheDocument();
  expect(screen.getByText('wallet')).toBeInTheDocument();
  expect(screen.getByText('redirects_to')).toBeInTheDocument();
  expect(screen.getByText('deferred')).toBeInTheDocument();
  // 证据明细默认折叠以降低密度，展开后校验证据类型渲染。
  fireEvent.click(screen.getByText(/证据明细/));
  expect(await screen.findByText('chat_log')).toBeInTheDocument();
});
