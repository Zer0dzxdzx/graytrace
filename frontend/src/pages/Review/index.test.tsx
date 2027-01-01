import type { ReactElement } from 'react';
import { fireEvent, render as renderBare, screen, waitFor, within } from '@testing-library/react';
import { App } from 'antd';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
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

// 保存成功的提示走 antd 的 App，和线上一样包一层
function render(ui: ReactElement) {
  return renderBare(<App>{ui}</App>);
}

// 同一句原文也会出现在原文条里，所以按分区查
function section(name: string | RegExp) {
  return within(screen.getByRole('region', { name }));
}

/** 每条材料的整句原文。依据标了色，一句话会拆成几段，所以比对整段文字 */
function quotes(within_: ReturnType<typeof section>, text: string) {
  return within_.queryAllByText((_, element) => element?.className === 'review-quoted' && element.textContent!.endsWith(text));
}

function filterButton(name: string) {
  return within(screen.getByRole('group', { name: /^按.*筛选/ })).getByRole('button', { name });
}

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

  expect(await screen.findByText('暂无案件')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1, name: '案件复核' })).toBeInTheDocument();

  expect(screen.getByRole('heading', { name: '样例案件' })).toBeInTheDocument();
  expect(screen.getAllByText(/还没有最近的分析结果，可以先用内置样例生成一个案件/).length).toBeGreaterThanOrEqual(1);
  expect(screen.queryByText('暂无打开的复核案件')).toBeNull();
  expect(screen.getByRole('button', { name: '用样例生成案件' })).toBeInTheDocument();
  expect(screen.getByText('通过')).toBeInTheDocument();
  expect(screen.getByText('驳回')).toBeInTheDocument();
  expect(screen.getByText('复核留痕')).toBeInTheDocument();
  expect(screen.getByText('更多入口')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: '去采集中心生成案件' })).toBeNull();

  fireEvent.click(screen.getByText('更多入口'));

  expect(screen.getByRole('link', { name: '去采集中心生成案件' })).toHaveAttribute('href', '/collectors');
  expect(screen.getByRole('link', { name: '去导入 / 分析' })).toHaveAttribute('href', '/import');
  expect(screen.getByRole('link', { name: '返回看板' })).toHaveAttribute('href', '/dashboard');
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

  expect(await screen.findByRole('heading', { level: 1, name: '案件复核' })).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith('/api/cases');
  expect(await screen.findByText('首单体验群风险')).toBeInTheDocument();
  expect(screen.getByText('个案件')).toHaveTextContent('3个案件');
  expect(screen.getByText('个待复核')).toHaveTextContent('1个待复核');
  expect(screen.getByText('个复核中')).toHaveTextContent('1个复核中');
  expect(screen.getByText('个已关闭')).toHaveTextContent('1个已关闭');
  expect(screen.getByText('首单体验群风险').closest('tr')).toHaveTextContent('待复核');
  expect(screen.getByText('复核中的跑分渠道')).toBeInTheDocument();
  expect(screen.getByText('已关闭的历史样本')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '进入复核 首单体验群风险' })).toHaveAttribute(
    'href',
    '/review/case-001',
  );

  fireEvent.click(filterButton('复核中'));
  expect(filterButton('复核中')).toHaveAttribute('aria-pressed', 'true');

  expect(screen.queryByText('首单体验群风险')).toBeNull();
  expect(screen.getByText('复核中的跑分渠道')).toBeInTheDocument();
  expect(screen.queryByText('已关闭的历史样本')).toBeNull();

  expect(screen.getByRole('button', { name: '用样例生成案件' })).toBeInTheDocument();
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

  fireEvent.click(screen.getByRole('button', { name: '用样例生成案件' }));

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
  expect(screen.getByRole('button', { name: '用样例生成案件' })).toBeInTheDocument();
  expect(screen.getByText('更多入口')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: '去采集中心生成案件' })).toBeNull();
});

test('direct review route previews the latest analysis snapshot when available', async () => {
  useAnalysisStore.getState().setResult([], casePayload.data.analysisSnapshot);

  renderReviewEmptyState();

  expect(await screen.findByText('暂无案件')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1, name: '案件复核' })).toBeInTheDocument();

  expect(screen.getByText('最近分析快照复核预览')).toBeInTheDocument();
  expect(screen.getByText('个实体')).toHaveTextContent('2个实体');
  expect(screen.getByText('条风险结论')).toHaveTextContent('1条风险结论');
  expect(screen.getByText('条关系')).toHaveTextContent('1条关系');
  expect(screen.getByText('优先复核风险')).toBeInTheDocument();
  expect(screen.getByText('诈骗引流')).toBeInTheDocument();
  expect(screen.getByText('高危')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: '证据摘录' })).toBeInTheDocument();
  expect(document.querySelector('blockquote')).toHaveTextContent('加 wx_****abc');
  expect(screen.getByText('wx_****abc', { selector: 'mark' })).toBeInTheDocument();
  expect(screen.getByText(/保存后自动进入案件复核/)).toBeInTheDocument();
  expect(screen.getByText('通过')).toBeInTheDocument();
  expect(screen.getByText('驳回')).toBeInTheDocument();
  expect(screen.getByText('复核留痕')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '保存并进入复核' })).toBeInTheDocument();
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

  fireEvent.click(screen.getByRole('button', { name: '保存并进入复核' }));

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
  expect(section('实体复核').getByRole('button', { name: 'wx_****abc' })).toBeInTheDocument();
  expect(section('风险复核').getByText('诈骗引流')).toBeInTheDocument();
  expect(section('关系复核').getByRole('button', { name: /^wx_\*{4}abc\s*→\s*体验群$/ })).toBeInTheDocument();
  expect(quotes(section('实体复核'), '加 wx_****abc').length).toBeGreaterThan(0);
  expect(screen.getByRole('button', { name: '导出复核报告' })).toBeInTheDocument();
  expect(document.querySelector('.review-summary__new')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: '通过实体 wx_****abc 第 1 行' }));

  await waitFor(() => {
    expect(fetch).toHaveBeenCalledWith(
      '/api/cases/case-001/review-decisions',
      expect.objectContaining({ method: 'PATCH' }),
    );
  });
  // 看得见的回答在那一行上，这一句只念给读屏软件听，不弹提示
  expect(await screen.findByText('已保存复核决策：wx_****abc 已通过')).toHaveClass('visually-hidden');
  expect(document.querySelector('.ant-message-notice')).toBeNull();
  expect(screen.getByRole('button', { name: '通过实体 wx_****abc 第 1 行' })).toHaveAttribute('aria-pressed', 'true');
  expect(section('实体复核').getByText('已通过')).toBeInTheDocument();
  // 刚做的决定当面画一遍，变了的条数也提示一下
  expect(document.querySelectorAll('.wb-qc--draw')).toHaveLength(1);
  expect(Array.from(document.querySelectorAll('.review-summary__new'), (count) => count.textContent)).toEqual(['1 条', expect.stringMatching(/条$/)]);
});

test('shows evidence quotes in review tables instead of raw evidence ids', async () => {
  renderReview();

  expect(await screen.findByText('首单体验群风险')).toBeInTheDocument();

  for (const [name, rows] of [['风险复核', 1], ['实体复核', 2], ['关系复核', 1]] as const) {
    expect(quotes(section(name), '加 wx_****abc')).toHaveLength(rows);
  }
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

  expect(quotes(section('实体复核'), '加 wx_****abc').length).toBeGreaterThan(0);
  expect(quotes(section('实体复核'), '第二条证据摘录').length).toBeGreaterThan(0);
  expect(screen.getByText('另 1 条材料')).toBeInTheDocument();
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

  // 错误写在出错的那一行里
  const failed = (await screen.findByText('案件请求失败（500）')).closest('tr')!;
  expect(failed).toHaveTextContent('wx_****abc');
  expect(failed).toHaveTextContent('待复核');
  expect(section('实体复核').getByRole('button', { name: 'wx_****abc' })).toBeInTheDocument();
  expect(section('风险复核').getByText('诈骗引流')).toBeInTheDocument();
  expect(section('关系复核').getByRole('button', { name: /^wx_\*{4}abc\s*→\s*体验群$/ })).toBeInTheDocument();
  expect(quotes(section('实体复核'), '加 wx_****abc').length).toBeGreaterThan(0);
  // 还能再试
  expect(screen.getByRole('button', { name: '通过实体 wx_****abc 第 1 行' })).toBeEnabled();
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
  // 正在保存的那个按钮换成「保存中」，再点一次也不会重复提交
  const clicked = screen.getByRole('button', { name: '通过实体 wx_****abc 第 1 行' });
  expect(clicked).toHaveTextContent('保存中');
  expect(clicked).toHaveAttribute('aria-busy', 'true');
  fireEvent.click(clicked);
  await waitFor(() => expect(screen.getByRole('button', { name: '驳回实体 体验群 第 2 行' })).toBeEnabled());
  expect(vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(1);
});

test('renders review summary with approved, rejected, and pending counts', async () => {
  renderReview();

  expect(await screen.findByText('首单体验群风险')).toBeInTheDocument();

  // Summary section heading
  expect(screen.getByText('复核摘要')).toBeInTheDocument();

  // 0 approved, 0 rejected, 4 pending (2 entities + 1 risk + 1 relation)
  const count = (name: string) => screen.getByText(name, { selector: 'dt' }).nextElementSibling;
  expect(count('已通过')).toHaveTextContent('0 条');
  expect(count('已驳回')).toHaveTextContent('0 条');
  expect(count('待复核')).toHaveTextContent('4 条');
  expect(screen.getByText('风险、实体和关系一起算，共 4 条。每次通过或驳回都会写入复核记录。')).toBeInTheDocument();
});

test('renders only actionable status filters', async () => {
  renderReview();

  expect(await screen.findByText('首单体验群风险')).toBeInTheDocument();

  expect(filterButton('全部')).toHaveAttribute('aria-pressed', 'true');
  expect(filterButton('待复核')).toHaveAttribute('aria-pressed', 'false');
  expect(filterButton('已通过')).toHaveAttribute('aria-pressed', 'false');
  expect(filterButton('已驳回')).toHaveAttribute('aria-pressed', 'false');
  expect(screen.queryByRole('button', { name: '已修正' })).toBeNull();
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
  await waitFor(() => expect(screen.getByRole('button', { name: '驳回实体 体验群 第 2 行' })).toBeEnabled());
  const row = (name: string) => screen.queryByRole('button', { name });

  // Filter to "已通过" — only entity-1 should be visible
  fireEvent.click(filterButton('已通过'));

  expect(row('wx_****abc')).toBeInTheDocument();
  expect(row('体验群')).toBeNull();
  expect(row('诈骗引流')).toBeNull();
  expect(screen.getByText('没有「已通过」的风险。')).toBeInTheDocument();

  // Filter to "待复核" — entity-2 and risk-1 should be visible, entity-1 hidden
  fireEvent.click(filterButton('待复核'));

  expect(row('wx_****abc')).toBeNull();
  expect(row('体验群')).toBeInTheDocument();
  expect(row('诈骗引流')).toBeInTheDocument();

  // Filter back to "全部" — all rows visible
  fireEvent.click(filterButton('全部'));

  expect(row('wx_****abc')).toBeInTheDocument();
  expect(row('体验群')).toBeInTheDocument();
  expect(row('诈骗引流')).toBeInTheDocument();
});

test('renders review workspace enums in Chinese display labels', async () => {
  renderReview();

  expect(await screen.findByText('首单体验群风险')).toBeInTheDocument();

  expect(screen.getByText('案件状态').nextElementSibling).toHaveTextContent('待复核');
  expect(screen.getByText('账号')).toBeInTheDocument();
  expect(screen.getByText('群组')).toBeInTheDocument();
  expect(section('风险复核').getByText('诈骗引流')).toBeInTheDocument();
  expect(screen.getByText('高危')).toBeInTheDocument();
  expect(section('关系复核').getByText('引流至')).toBeInTheDocument();
  // 证据明细默认折叠以降低密度，展开后校验证据类型中文标签。
  expect(section(/^证据明细/).queryByRole('table')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '展开证据明细' }));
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
  expect(section('实体复核').getByText('wallet')).toBeInTheDocument();
  expect(screen.getByText('redirects_to')).toBeInTheDocument();
  expect(section('实体复核').getByText('deferred')).toBeInTheDocument();
  expect(screen.getByText('deferred', { selector: 'dt' }).nextElementSibling).toHaveTextContent('1 条');
  // 证据明细默认折叠以降低密度，展开后校验证据类型渲染。
  expect(section(/^证据明细/).queryByRole('table')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '展开证据明细' }));
  expect(await screen.findByText('chat_log')).toBeInTheDocument();
});

test('shows the original sentence of the top risk first, then of whatever is picked', async () => {
  renderReview();
  expect(await screen.findByText('首单体验群风险')).toBeInTheDocument();

  const strip = screen.getByRole('region', { name: '原文' });
  expect(strip).toHaveTextContent('加 wx_****abc');
  expect(strip).toHaveTextContent('诈骗引流，高危，90%');

  const group = section('实体复核').getByRole('button', { name: '体验群' });
  expect(group).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(group);

  expect(group).toHaveAttribute('aria-pressed', 'true');
  expect(strip).toHaveTextContent('体验群 群组，82%');
});

test('pages long tables eight rows at a time and keeps a note that is already stored', async () => {
  const entities = Array.from({ length: 10 }, (_, i) => ({
    ...casePayload.data.analysisSnapshot.entities[0],
    id: `entity-${i + 1}`,
    valueMasked: `wx_****${i + 1}`,
  }));
  vi.mocked(fetch).mockImplementation(async () => new Response(
    JSON.stringify({
      ...casePayload,
      data: {
        ...casePayload.data,
        analysisSnapshot: { ...casePayload.data.analysisSnapshot, entities },
        reviewDecisions: [{ targetType: 'entity', targetId: 'entity-9', decision: 'rejected', note: '误报，是客服号' }],
      },
    }),
    { status: 200 },
  ));
  renderReview();
  expect(await screen.findByText('首单体验群风险')).toBeInTheDocument();

  expect(section('实体复核').getAllByRole('row')).toHaveLength(1 + 8);
  expect(section('实体复核').queryByText('wx_****9')).toBeNull();

  fireEvent.click(section('实体复核').getByTitle('2'));

  expect(section('实体复核').getAllByRole('row')).toHaveLength(1 + 2);
  expect(section('实体复核').getByText('wx_****9')).toBeInTheDocument();
  expect(section('实体复核').getByText('已驳回')).toBeInTheDocument();
  expect(section('实体复核').getByText('备注：误报，是客服号')).toBeInTheDocument();
});

test('writes each message once with its number and all the evidence marked', async () => {
  const text = '先加 wx_****abc 进体验群，今晚开单。';
  const evidence = (id: string, quoteMasked: string) => ({ ...casePayload.data.analysisSnapshot.evidenceItems[0], id, sourceIntelId: 'raw-1', quoteMasked });
  vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({
    ...casePayload,
    data: {
      ...casePayload.data,
      analysisSnapshot: {
        ...casePayload.data.analysisSnapshot,
        cleanIntels: [{ id: 'clean-1', rawIntelId: 'raw-1', cleanTextMasked: text, redactionStatus: 'redacted', piiFlags: [] }],
        entities: [
          { ...casePayload.data.analysisSnapshot.entities[0], evidenceIds: ['ev-1'] },
          { ...casePayload.data.analysisSnapshot.entities[1], evidenceIds: ['ev-2'] },
        ],
        evidenceItems: [evidence('ev-1', 'wx_****abc 进'), evidence('ev-2', '体验群，今')],
        riskFindings: [{ ...casePayload.data.analysisSnapshot.riskFindings[0], evidenceIds: ['ev-1', 'ev-2'] }],
      },
    },
  }), { status: 200 }));
  renderReview();
  expect(await screen.findByText('首单体验群风险')).toBeInTheDocument();

  const [quote, ...rest] = quotes(section('风险复核'), text);
  expect(rest).toEqual([]);
  expect(quote).toHaveTextContent(`材料 1${text}`);
  expect(Array.from(quote.querySelectorAll('mark'), (mark) => mark.textContent)).toEqual(['wx_****abc', '体验群']);
});

test('keeps the note and the corrected value when the decision changes', async () => {
  const stored = { targetType: 'entity', targetId: 'entity-1', decision: 'corrected', note: '误报，是客服号', correctedValueMasked: 'wx_****abd' };
  vi.mocked(fetch).mockImplementation(async () => new Response(
    JSON.stringify({ ...casePayload, data: { ...casePayload.data, reviewDecisions: [stored] } }),
    { status: 200 },
  ));
  renderReview();
  expect(await screen.findByText('修正为：wx_****abd')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '通过实体 wx_****abc 第 1 行' }));
  await screen.findByText('已保存复核决策：wx_****abc 已通过');

  const [, init] = vi.mocked(fetch).mock.calls.find(([url]) => String(url).endsWith('/review-decisions'))!;
  expect(JSON.parse(String(init!.body)).decisions).toEqual([{ ...stored, decision: 'approved' }]);
});

test('reports a failed demo run next to the button and keeps the page', async () => {
  renderReviewEmptyState();
  expect(await screen.findByText('暂无案件')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '用样例生成案件' }));
  expect(screen.getByRole('button', { name: '正在分析样例' })).toBeDisabled();

  expect(await screen.findByRole('alert')).toHaveTextContent('案件没有生成');
  expect(screen.getByRole('button', { name: '用样例生成案件' })).toBeEnabled();
  expect(screen.getByText('暂无案件')).toBeInTheDocument();
});

test('hands the snapshot and the review decisions over to the report', async () => {
  function ReportProbe() {
    const { pathname, state } = useLocation();
    return <pre>{JSON.stringify({ pathname, state })}</pre>;
  }
  render(
    <MemoryRouter initialEntries={['/review/case-001']}>
      <Routes>
        <Route path="/review/:caseId" element={<ReviewPage />} />
        <Route path="/report/:id" element={<ReportProbe />} />
      </Routes>
    </MemoryRouter>,
  );
  fireEvent.click(await screen.findByRole('button', { name: '通过实体 wx_****abc 第 1 行' }));
  await screen.findByText('已保存复核决策：wx_****abc 已通过');
  fireEvent.click(screen.getByRole('button', { name: '导出复核报告' }));

  const handed = JSON.parse(document.querySelector('pre')!.textContent!);
  expect(handed.pathname).toBe('/report/report-1');
  expect(handed.state.caseId).toBe('case-001');
  expect(handed.state.analysisSnapshot).toEqual(casePayload.data.analysisSnapshot);
  expect(handed.state.reviewDecisions).toEqual([{ targetType: 'entity', targetId: 'entity-1', decision: 'approved', note: '' }]);
});
