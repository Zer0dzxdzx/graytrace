import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import DashboardPage from './index';
import * as analyzeApi from '../../api/analyze';
import * as lexiconApi from '../../api/lexicon';
import type { AnalysisRunResult } from '../../api/analyze';
import { useAnalysisStore } from '../../store/analysisStore';
import { useGraphStore } from '../../store/graphStore';
import RelationGraph from '../../components/RelationGraph';

vi.mock('../../api/analyze');
vi.mock('../../api/lexicon');

vi.mock('../../components/RelationGraph', () => ({
  default: vi.fn(() => <div data-testid="relation-graph-mock" />),
}));

const mockRunAnalysis = vi.mocked(analyzeApi.runAnalysis);
const mockGetLexiconStats = vi.mocked(lexiconApi.getLexiconStats);
const mockGetLexiconPending = vi.mocked(lexiconApi.getLexiconPending);
const mockGetLexiconMainTerms = vi.mocked(lexiconApi.getLexiconMainTerms);

const mockResult: AnalysisRunResult = {
  report: null,
  cleanIntels: [
    {
      id: 'ci-1',
      rawIntelId: 'ri-1',
      cleanTextMasked: 'cleaned text ****',
      redactionStatus: 'redacted' as const,
      piiFlags: ['phone'],
    },
    {
      id: 'ci-2',
      rawIntelId: 'ri-2',
      cleanTextMasked: 'plain text',
      redactionStatus: 'not_required' as const,
      piiFlags: [],
    },
  ],
  entities: [
    {
      id: 'e-1',
      type: 'account' as const,
      valueMasked: 'user***@example.com',
      confidence: 0.92,
      evidenceIds: ['ev-1'],
    },
    {
      id: 'e-2',
      type: 'slang' as const,
      valueMasked: '纯C源',
      confidence: 0.88,
      evidenceIds: ['ev-1'],
    },
    {
      id: 'e-3',
      type: 'platform' as const,
      valueMasked: 'Telegram',
      confidence: 0.95,
      evidenceIds: ['ev-2'],
    },
  ],
  relations: [
    {
      id: 'r-1',
      sourceEntityId: 'e-1',
      targetEntityId: 'e-2',
      relationType: 'uses_tool' as const,
      confidence: 0.85,
      evidenceIds: ['ev-1'],
    },
  ],
  riskFindings: [
    {
      id: 'rf-1',
      riskType: 'fraud_traffic' as const,
      riskLevel: 'high' as const,
      confidence: 0.9,
      evidenceIds: ['ev-1'],
    },
    {
      id: 'rf-2',
      riskType: 'other' as const,
      riskLevel: 'medium' as const,
      confidence: 0.7,
      evidenceIds: ['ev-2'],
    },
  ],
  evidenceItems: [
    {
      id: 'ev-1',
      sourceIntelId: 'ri-1',
      quoteMasked: '加微信 **** 看纯C源',
      evidenceType: 'source_quote' as const,
      createdAt: '2025-01-01T00:00:00Z',
    },
    {
      id: 'ev-2',
      sourceIntelId: 'ri-2',
      quoteMasked: 'TG群: ****',
      evidenceType: 'source_quote' as const,
      createdAt: '2025-01-01T00:00:00Z',
    },
  ],
  agentSteps: [
    {
      id: 'as-1',
      agentName: 'compliance_clean' as const,
      status: 'success' as const,
      inputSummary: 'raw intel input',
      outputSummary: 'PII redacted, 2 items cleaned',
      durationMs: 120,
      createdAt: '2025-01-01T00:00:00Z',
    },
    {
      id: 'as-2',
      agentName: 'classify_extract' as const,
      status: 'success' as const,
      inputSummary: 'cleaned intel',
      outputSummary: '3 entities, 2 risk findings extracted',
      durationMs: 200,
      createdAt: '2025-01-01T00:00:00Z',
    },
  ],
};

function renderPage() {
  return render(
    <MemoryRouter>
      <DashboardPage />
    </MemoryRouter>,
  );
}

function renderPageWithHash(hash: string) {
  return render(
    <MemoryRouter initialEntries={[`/dashboard${hash}`]}>
      <DashboardPage />
    </MemoryRouter>,
  );
}

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location-path">{location.pathname}</span>;
}

function renderPageWithRoutes() {
  return render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <LocationProbe />
      <Routes>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/clean" element={<div>clean route</div>} />
        <Route path="/review/:caseId" element={<div>review route</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

const mockResultWithReport: AnalysisRunResult = {
  ...mockResult,
  report: {
    id: 'rpt-001',
    title: 'Test Report',
    sections: [
      {
        heading: 'Section 1',
        body: 'Body 1',
        evidenceIds: ['ev-1'],
      },
      {
        heading: 'Section 2',
        body: 'Body 2',
        evidenceIds: ['ev-1', 'ev-2'],
      },
    ],
    evidenceIds: ['ev-1', 'ev-2'],
    qualityIssues: [],
    createdAt: '2025-01-01T00:00:00Z',
  },
};

describe('DashboardPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetLexiconStats.mockReturnValue(new Promise(() => {}));
    mockGetLexiconPending.mockResolvedValue([]);
    mockGetLexiconMainTerms.mockResolvedValue([{ word: '进群', aliases: [] }]);
    useAnalysisStore.setState({ lastResult: null, lastInput: null });
    useGraphStore.getState().resetGraphStore();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows empty state alert when store has no data', () => {
    renderPage();
    expect(screen.getByText('暂无分析数据')).toBeInTheDocument();
    expect(screen.getByText(/可以先载入内置 Demo 数据快速查看看板效果/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '载入 Demo 数据' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '前往导入页' })).toHaveAttribute('href', '/import');
  });

  it('keeps lexicon review reachable from the empty dashboard state', async () => {
    mockGetLexiconStats.mockResolvedValue({
      mainLexiconSize: 40,
      pendingCount: 17,
      lexiconVersion: 'v1',
    });
    renderPage();

    const lexiconEntry = await screen.findByRole('button', { name: '审核候选词' });
    expect(screen.getByText('40 条')).toBeInTheDocument();
    expect(screen.getByText('17 条待审')).toBeInTheDocument();

    fireEvent.click(lexiconEntry);

    await waitFor(() => {
      expect(screen.getByText('黑话词库审核')).toBeInTheDocument();
    });
    expect(screen.getByText('暂无待审候选词，请运行分析后查看')).toBeInTheDocument();
  });

  it('loads demo analysis from the empty dashboard state', async () => {
    mockRunAnalysis.mockResolvedValueOnce(mockResult);
    renderPageWithRoutes();

    fireEvent.click(screen.getByRole('button', { name: '载入 Demo 数据' }));

    await waitFor(() => {
      expect(mockRunAnalysis).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            content: expect.stringContaining('内部学习群'),
            sourceType: 'simulated',
          }),
        ]),
      );
    });
    expect(useAnalysisStore.getState().lastResult).toEqual(mockResult);
    await waitFor(() => {
      expect(screen.getByTestId('location-path')).toHaveTextContent('/clean');
    });
  });

  it('shows an error state when demo analysis fails from the empty dashboard state', async () => {
    mockRunAnalysis.mockRejectedValueOnce(new Error('Demo 分析失败'));
    renderPageWithRoutes();

    fireEvent.click(screen.getByRole('button', { name: '载入 Demo 数据' }));

    await waitFor(() => {
      expect(mockRunAnalysis).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({
            content: expect.stringContaining('内部学习群'),
            sourceType: 'simulated',
          }),
        ]),
      );
    });
    expect(useAnalysisStore.getState().error).toBe('Demo 分析失败');
    expect(screen.getByText('分析失败')).toBeInTheDocument();
    expect(screen.getByText('Demo 分析失败')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '返回导入页' })).toHaveAttribute('href', '/import');
    expect(screen.getByTestId('location-path')).toHaveTextContent('/dashboard');
  });

  it('renders 4 KPI cards when store has data', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        mockResult,
      );
    renderPage();

    // KPI card values are rendered in <h2>
    const headings = document.querySelectorAll('h2');
    const headingTexts = Array.from(headings).map((h) => h.textContent);
    expect(headingTexts).toEqual(['3', '2', '2', '2']);

    // AgentTimeline step numbers exist
    const twos = screen.getAllByText('2');
    expect(twos.length).toBeGreaterThanOrEqual(2);
    const ones = screen.getAllByText('1');
    expect(ones.length).toBeGreaterThanOrEqual(2);
  });

  it('explains the hybrid Agent pipeline instead of implying every step is LLM-only', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        mockResult,
      );
    renderPage();

    expect(screen.getByText('混合式 Agent pipeline')).toBeInTheDocument();
    expect(screen.getByText('规则安全层')).toBeInTheDocument();
    expect(screen.getByText('词库抽取')).toBeInTheDocument();
    expect(screen.getByText('图谱证据绑定')).toBeInTheDocument();
    expect(screen.getByText('LLM 研判报告')).toBeInTheDocument();
  });

  it('renders KPI cards in a single flex row', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        mockResultWithReport,
      );

    renderPage();

    expect(screen.getAllByText('实体总数').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('风险发现')).toBeInTheDocument();
    expect(screen.getByText('Agent 执行')).toBeInTheDocument();
    expect(screen.getByText('高危实体')).toBeInTheDocument();
  });

  it('frames the value guide as an internal investigation path', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        mockResultWithReport,
      );

    renderPage();

    expect(screen.queryByText('演示看点')).not.toBeInTheDocument();
    expect(screen.getByText('研判路径')).toBeInTheDocument();
    expect(screen.getByText('高危实体核查')).toBeInTheDocument();
    expect(screen.getByText('证据链回溯')).toBeInTheDocument();
    expect(screen.getByText('处置闭环')).toBeInTheDocument();
  });

  it('shows an explicit next-step disposal guide after analysis completes', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        mockResultWithReport,
      );

    renderPage();

    const guide = screen.getByLabelText('下一步处置');
    expect(within(guide).getByText('下一步处置')).toBeInTheDocument();
    expect(within(guide).getByText('查看高危实体')).toBeInTheDocument();
    expect(within(guide).getByText('保存案件')).toBeInTheDocument();
    expect(within(guide).getByText('进入复核')).toBeInTheDocument();
    expect(within(guide).getByText('导出报告')).toBeInTheDocument();
    expect(within(guide).getByRole('button', { name: '保存为案件' })).toBeInTheDocument();
    expect(within(guide).getByRole('button', { name: '查看报告' })).toBeInTheDocument();
  });

  it('separates unique evidence count from evidence reference count', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        mockResultWithReport,
      );

    renderPage();

    const evidencePanel = screen.getByText('证据链回溯').closest('.insight-panel');
    expect(evidencePanel).not.toBeNull();
    expect(evidencePanel as HTMLElement).toHaveTextContent('唯一证据数');
    expect(evidencePanel as HTMLElement).toHaveTextContent('2');
    expect(evidencePanel as HTMLElement).toHaveTextContent('证据引用次数');
    expect(evidencePanel as HTMLElement).toHaveTextContent('3');
  });

  it('links to the defense artifact when a report exists', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        mockResultWithReport,
      );
    renderPage();

    expect(screen.getByRole('link', { name: /查看对抗方案/ })).toHaveAttribute(
      'href',
      '/report/rpt-001',
    );
  });

  it('saves the current analysis as a local case', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => (
      new Response(
        JSON.stringify({
          ok: true,
          data: {
            id: 'case-001',
            title: '分析案件',
            status: 'new',
            analysisSnapshot: mockResultWithReport,
            reviewDecisions: [],
            createdAt: '2026-06-04T08:00:00Z',
            updatedAt: '2026-06-04T08:00:00Z',
          },
          error: null,
        }),
        { status: 200 },
      )
    )));
    useAnalysisStore.getState().setResult(
      [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
      mockResultWithReport,
    );

    renderPageWithRoutes();

    fireEvent.click(screen.getByRole('button', { name: '保存为案件' }));

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        '/api/cases',
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: expect.stringContaining('"analysisSnapshot"'),
        }),
      );
    });
    await waitFor(() => {
      expect(screen.getByTestId('location-path')).toHaveTextContent('/review/case-001');
    });
  });

  it('prevents duplicate case creation when save actions are triggered before rerender', async () => {
    let postCount = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      postCount += 1;
      return new Response(
        JSON.stringify({
          ok: true,
          data: {
            id: 'case-001',
            title: '分析案件',
            status: 'new',
            analysisSnapshot: mockResultWithReport,
            reviewDecisions: [],
            createdAt: '2026-06-04T08:00:00Z',
            updatedAt: '2026-06-04T08:00:00Z',
          },
          error: null,
        }),
        { status: 200 },
      );
    }));
    useAnalysisStore.getState().setResult(
      [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
      mockResultWithReport,
    );

    renderPageWithRoutes();

    const topSave = screen.getByRole('button', { name: '保存为案件' });
    const bottomSave = screen.getByRole('button', { name: '底部保存为案件' });

    await act(async () => {
      fireEvent.click(topSave);
      fireEvent.click(bottomSave);
    });

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        '/api/cases',
        expect.objectContaining({ method: 'POST' }),
      );
    });
    expect(postCount).toBe(1);
  });

  it('counts high-risk entities from evidence-linked entity risk levels', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        mockResult,
      );
    renderPage();

    const highRiskCard = screen.getByText('高危实体').closest('.kpi-card--warning');

    expect(highRiskCard).not.toBeNull();
    expect(
      within(highRiskCard as HTMLElement).getByRole('heading', { level: 2 }),
    ).toHaveTextContent('2');
    expect(within(highRiskCard as HTMLElement).getByText('按证据关联实体计')).toBeInTheDocument();
  });

  it('surfaces a compact high-risk entity summary before the full entity table', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        mockResult,
      );
    renderPage();

    const summary = screen.getByLabelText('高危实体摘要');
    const fullTableTitle = screen.getByText('风险实体分析表');

    expect(summary).toHaveTextContent('高危实体 Top 3');
    expect(within(summary).getByText('user***@example.com')).toBeInTheDocument();
    expect(within(summary).getByText('纯C源')).toBeInTheDocument();
    expect(within(summary).getByRole('button', { name: '查看完整实体表' })).toBeInTheDocument();
    expect(summary.compareDocumentPosition(fullTableTitle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps deep analysis and graph before the full entity table, with case actions at the bottom', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        mockResultWithReport,
      );
    renderPage();

    // Layout intent: high-value visuals (deep analysis, graph) come before the
    // exhaustive entity table; the case-actions bar closes out the page below it.
    const fullTableTitle = screen.getByText('风险实体分析表');
    expect(screen.getByText('风险深度分析').compareDocumentPosition(fullTableTitle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('关系图谱').compareDocumentPosition(fullTableTitle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByLabelText('看板操作').compareDocumentPosition(fullTableTitle) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it('scrolls the full-table shortcut to the table area instead of the summary card top', () => {
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        mockResult,
      );
    renderPage();

    const summary = screen.getByLabelText('高危实体摘要');
    fireEvent.click(within(summary).getByRole('button', { name: '查看完整实体表' }));

    const scrollTarget = document.getElementById('risk-entity-table');
    expect(scrollTarget).not.toBeNull();
    expect(scrollTarget).not.toContainElement(summary);
    expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
    expect(scrollIntoViewMock.mock.contexts[0]).toBe(scrollTarget);
  });

  it('uses the highest linked evidence risk level for multi-evidence entities', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        {
          ...mockResult,
          entities: [
            {
              id: 'e-multi',
              type: 'account' as const,
              valueMasked: 'acct_****_demo',
              confidence: 0.91,
              evidenceIds: ['ev-medium', 'ev-high'],
            },
          ],
          riskFindings: [
            {
              id: 'rf-medium',
              riskType: 'other' as const,
              riskLevel: 'medium' as const,
              confidence: 0.7,
              evidenceIds: ['ev-medium'],
            },
            {
              id: 'rf-high',
              riskType: 'fraud_traffic' as const,
              riskLevel: 'high' as const,
              confidence: 0.9,
              evidenceIds: ['ev-high'],
            },
          ],
        },
      );
    renderPage();

    const highRiskCard = screen.getByText('高危实体').closest('.kpi-card--warning');

    expect(highRiskCard).not.toBeNull();
    expect(
      within(highRiskCard as HTMLElement).getByRole('heading', { level: 2 }),
    ).toHaveTextContent('1');
    expect(screen.getAllByText('高危').length).toBeGreaterThanOrEqual(1);
  });

  it('renders entity Table when store has data', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        mockResult,
      );
    renderPage();

    expect(screen.getAllByText('user***@example.com').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('纯C源').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Telegram')).toBeInTheDocument();
  });

  it('renders official feature signal labels for slang and account entities', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        mockResult,
      );
    renderPage();

    expect(screen.getByRole('columnheader', { name: '标识特征' })).toBeInTheDocument();
    expect(screen.getByText('话术指纹')).toBeInTheDocument();
    expect(screen.getByText('账号模式')).toBeInTheDocument();
    expect(
      screen.getByLabelText(
        '标识特征：话术指纹，黑话、固定话术或变体表达（标识特征覆盖·话术指纹），可用于识别相似引流脚本。',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(
        '标识特征：账号模式，账号前缀/格式特征（标识特征覆盖·账号模式，如 wx_/tg_/6228...），可用于识别复用资产。',
      ),
    ).toBeInTheDocument();
  });

  it('renders contact entities as account pattern feature signals', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        {
          ...mockResult,
          entities: [
            {
              id: 'e-contact',
              type: 'contact' as const,
              valueMasked: '****',
              confidence: 0.84,
              evidenceIds: ['ev-1'],
            },
          ],
        },
      );
    renderPage();

    expect(screen.getByText('账号模式')).toBeInTheDocument();
    expect(
      screen.getByLabelText(
        '标识特征：账号模式，联系方式或账号格式特征（标识特征覆盖·账号模式），可用于识别复用资产。',
      ),
    ).toBeInTheDocument();
  });

  it('renders link feature signal labels for link entities', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        {
          ...mockResult,
          entities: [
            ...mockResult.entities,
            {
              id: 'e-link',
              type: 'link' as const,
              valueMasked: 'https://example.com/<hash>',
              confidence: 0.86,
              evidenceIds: ['ev-1'],
            },
          ],
        },
      );
    renderPage();

    expect(screen.getByText('链接模式')).toBeInTheDocument();
  });

  it('does not render unbacked entity status labels', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        mockResult,
      );
    renderPage();

    expect(screen.queryByText('状态')).not.toBeInTheDocument();
    expect(screen.queryByText('分析中')).not.toBeInTheDocument();
    expect(screen.queryByText('已锁定')).not.toBeInTheDocument();
    expect(screen.queryByText('已确认')).not.toBeInTheDocument();
  });

  it('renders evidence source count in entity table', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        mockResult,
      );
    renderPage();

    expect(screen.getAllByText('证据来源数').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('1').length).toBeGreaterThanOrEqual(1);
  });

  it('selects graph entity when table detail action is clicked', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        mockResult,
      );
    renderPage();

    fireEvent.click(screen.getAllByRole('button', { name: /详情/ })[0]);

    expect(useGraphStore.getState().selectedEntityId).toBe('e-1');
  });

  it('renders risk type distribution from real risk findings', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        mockResult,
      );
    renderPage();

    expect(screen.getByText('风险类型分布')).toBeInTheDocument();
    expect(screen.getByText('诈骗引流')).toBeInTheDocument();
    expect(screen.getByText('其他')).toBeInTheDocument();
  });

  it('renders agent overview from real agent steps only', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        mockResult,
      );
    renderPage();

    expect(screen.getAllByText('文本清洗').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('实体抽取').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('信息提取')).not.toBeInTheDocument();
    expect(screen.queryByText('风险识别')).not.toBeInTheDocument();
    expect(screen.queryByText('报告生成')).not.toBeInTheDocument();
  });

  it('renders agent overview with ring chart and completion stats', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        mockResult,
      );
    renderPage();

    const overview = document.querySelector('.agent-overview') as HTMLElement;
    expect(overview).not.toBeNull();
    // ring chart shows pass rate
    expect(within(overview).getByText('100%')).toBeInTheDocument();
    // stat labels are separate from numbers
    expect(within(overview).getByText('通过')).toBeInTheDocument();
    expect(within(overview).getByText('失败')).toBeInTheDocument();
    // agent row labels and descriptions
    expect(within(overview).getByText('文本清洗')).toBeInTheDocument();
    expect(within(overview).getByText('脱敏与规范化处理')).toBeInTheDocument();
    expect(within(overview).getByText('实体抽取')).toBeInTheDocument();
    // SVG ring chart exists
    expect(overview.querySelector('svg circle')).not.toBeNull();
    expect(within(overview).getAllByText('已通过')).toHaveLength(2);
  });

  it('keeps agent overview statistics and descriptions clear for mixed statuses', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        {
          ...mockResult,
          agentSteps: [
            mockResult.agentSteps[0],
            { ...mockResult.agentSteps[1], id: 'as-2', status: 'failed' as const },
            {
              ...mockResult.agentSteps[1],
              id: 'as-3',
              agentName: 'cluster_link' as const,
              status: 'running' as const,
            },
            {
              ...mockResult.agentSteps[1],
              id: 'as-4',
              agentName: 'report_qa' as const,
              status: 'pending' as const,
            },
          ],
        },
      );
    renderPage();

    const overview = document.querySelector('.agent-overview') as HTMLElement;
    expect(within(overview).getByText('25%')).toBeInTheDocument();
    // stat numbers and labels are now separate elements
    const statNums = overview.querySelectorAll('.agent-overview-kpi__stat-num');
    const statNumTexts = Array.from(statNums).map((el) => el.textContent);
    expect(statNumTexts).toContain('1'); // pass count
    expect(statNumTexts).toContain('1'); // fail count (only one "1" from pass, but fail also has 1)
    // Verify status labels
    expect(within(overview).getByText('未通过')).toBeInTheDocument();
    expect(within(overview).getByText('执行中')).toBeInTheDocument();
    expect(within(overview).getByText('等待中')).toBeInTheDocument();
    // descriptions still render
    expect(within(overview).getByText('实体与风险线索抽取')).toBeInTheDocument();
    expect(within(overview).queryByText('实体与风险线索完成')).not.toBeInTheDocument();
  });

  /* ── hash-driven section entity highlighting ── */

  it('selects first matched entity when URL has #section-001 hash', async () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        mockResultWithReport,
      );
    renderPageWithHash('#section-001');

    // section-001 evidenceIds=['ev-1'] matches e-1 (ev-1) and e-2 (ev-1)
    await waitFor(() => {
      expect(useGraphStore.getState().selectedEntityId).toBe('e-1');
    });
  });

  it('pins all entities matched by section evidenceIds', async () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        mockResultWithReport,
      );
    renderPageWithHash('#section-002');

    // section-002 evidenceIds=['ev-1','ev-2'] matches e-1, e-2, e-3
    await waitFor(() => {
      const pinned = useGraphStore.getState().pinnedEntityIds;
      expect(pinned).toContain('e-1');
      expect(pinned).toContain('e-2');
      expect(pinned).toContain('e-3');
      expect(pinned.length).toBe(3);
    });
  });

  it('ignores out-of-range section hash without crashing', async () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        mockResultWithReport,
      );
    renderPageWithHash('#section-999');

    // No entity selected, page renders normally
    await waitFor(() => {
      expect(useGraphStore.getState().selectedEntityId).toBeNull();
      expect(useGraphStore.getState().pinnedEntityIds).toEqual([]);
    });
    expect(screen.getByText('AI 风险实体分析中心')).toBeInTheDocument();
  });

  it('passes entities, relations, evidenceItems, reportId to RelationGraph', () => {
    useAnalysisStore
      .getState()
      .setResult(
        [{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }],
        {
          ...mockResult,
          report: {
            id: 'rpt-001',
            title: 'Test Report',
            sections: [],
            evidenceIds: [],
            qualityIssues: [],
            createdAt: '2025-01-01T00:00:00Z',
          },
        },
      );
    renderPage();

    expect(RelationGraph).toHaveBeenCalledWith(
      expect.objectContaining({
        entities: mockResult.entities,
        relations: mockResult.relations,
        evidenceItems: mockResult.evidenceItems,
        reportId: 'rpt-001',
      }),
      expect.anything(),
    );
  });
});
