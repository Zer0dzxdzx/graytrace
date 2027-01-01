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

/** 放进一份结果，再打开看板 */
function show(result: AnalysisRunResult, hash = '') {
  useAnalysisStore.getState().setResult([{ content: 'test', sourceType: 'simulated', createdAt: '2025-01-01T00:00:00Z' }], result);
  return hash ? renderPageWithHash(hash) : renderPage();
}

const table = () => document.getElementById('risk-entity-table')!;
const rows = () => within(table()).getAllByRole('row').slice(1);
const names = () => rows().map((row) => within(row).getByRole('button').textContent);
const strip = () => screen.getByRole('region', { name: '原文' });
const pickInTable = (name: string) => fireEvent.click(within(table()).getByRole('button', { name }));
const section = (name: string | RegExp) => screen.getByRole('heading', { name }).closest('section')!;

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
    expect(screen.getByText(/可以先跑一遍内置样例，看看看板的效果/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '跑一遍样例' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '前往情报导入' })).toHaveAttribute('href', '/import');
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
    expect(screen.getByText(/^暂无待审候选词。/)).toBeInTheDocument();
  });

  it('loads demo analysis from the empty dashboard state', async () => {
    mockRunAnalysis.mockResolvedValueOnce(mockResult);
    renderPageWithRoutes();

    fireEvent.click(screen.getByRole('button', { name: '跑一遍样例' }));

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
    mockRunAnalysis.mockRejectedValueOnce(new Error('样例分析失败'));
    renderPageWithRoutes();

    fireEvent.click(screen.getByRole('button', { name: '跑一遍样例' }));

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
    expect(useAnalysisStore.getState().error).toBe('样例分析失败');
    expect(screen.getByText('分析失败')).toBeInTheDocument();
    expect(screen.getByText('样例分析失败')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '返回情报导入' })).toHaveAttribute('href', '/import');
    expect(screen.getByTestId('location-path')).toHaveTextContent('/dashboard');
  });

  it('shows the four figures of the result beside the title', () => {
    show(mockResult);

    const header = screen.getByRole('heading', { level: 1, name: '分析看板' }).closest('header')!;
    expect(header).toHaveTextContent('3个实体');
    expect(header).toHaveTextContent('1条关系');
    expect(header).toHaveTextContent('2条风险结论，1 高危 1 中危');
    expect(header).toHaveTextContent('2个高危实体');
  });

  it('says how each step was done instead of implying every step is LLM-only', () => {
    show({
      ...mockResult,
      agentSteps: (['compliance_clean', 'classify_extract', 'cluster_link', 'report_qa'] as const)
        .map((agentName) => ({ ...mockResult.agentSteps[0], id: agentName, agentName })),
    });

    const steps = within(section(/用时/)).getAllByRole('listitem').map((item) => item.textContent);
    expect(steps[0]).toContain('合规清洗不调大模型');
    expect(steps[1]).toContain('分类抽取规则和词库，大模型可选');
    expect(steps[2]).toContain('关系绑定不调大模型');
    expect(steps[3]).toContain('研判质检大模型写，规则核对');
  });

  it('lists every risk finding, the most serious first, and shows its original sentence when clicked', () => {
    show(mockResultWithReport);

    const list = screen.getByRole('list', { name: '2 条风险结论' });
    const items = within(list).getAllByRole('button');
    expect(items.map((item) => item.textContent)).toEqual(['高危诈骗引流 材料 190%', '中危其他 材料 270%']);
    expect(items[0]).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(items[1]);
    expect(items[1]).toHaveAttribute('aria-pressed', 'true');
    expect(strip()).toHaveTextContent('材料 2');
    expect(strip()).toHaveTextContent('plain text');
    expect(strip()).toHaveTextContent('其他，中危，70%。');
  });

  it('frames the page as an investigation, without demo talk', () => {
    show(mockResultWithReport);

    expect(screen.queryByText('演示看点')).not.toBeInTheDocument();
    const headings = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
    expect(headings).toEqual(expect.arrayContaining(['2 条风险结论', '先查这 2 个高危实体', '实体表', '风险类型分布', '证据数量', '词库审核']));
  });

  it('offers the next steps after analysis completes', () => {
    show(mockResultWithReport);

    const side = screen.getByRole('complementary', { name: '结论与下一步' });
    expect(within(side).getByRole('button', { name: '保存为案件' })).toBeInTheDocument();
    expect(within(side).getByRole('link', { name: '查看报告' })).toBeInTheDocument();
    expect(within(side).getByRole('list', { name: '高危实体' })).toBeInTheDocument();
    const pager = screen.getByRole('navigation', { name: '上一步与下一步' });
    expect(within(pager).getByRole('link', { name: '上一步：关系绑定' })).toHaveAttribute('href', '/link');
    expect(within(pager).getByRole('link', { name: '下一步：研判报告' })).toHaveAttribute('href', '/report/rpt-001');
  });

  it('offers to upload more, and no report link, when there is no report', () => {
    show(mockResult);

    expect(screen.getByRole('link', { name: '上传更多情报' })).toHaveAttribute('href', '/import');
    expect(screen.queryByRole('link', { name: /报告/ })).toBeNull();
  });

  it('separates the evidence that was kept from what the report and its chapters cite', () => {
    const { unmount } = show({ ...mockResultWithReport, report: { ...mockResultWithReport.report!, sections: mockResultWithReport.report!.sections.slice(0, 1) } });

    expect(section('证据数量')).toHaveTextContent(`留下的证据${mockResult.evidenceItems.length} 条`);
    expect(section('证据数量')).toHaveTextContent('报告引用的证据2 条');
    expect(section('证据数量')).toHaveTextContent('写进各章的证据1 条');
    unmount();
    show(mockResult);
    expect(section('证据数量')).not.toHaveTextContent('报告');
  });

  it('links to the defense artifact when a report exists', () => {
    show(mockResultWithReport);

    expect(screen.getByRole('link', { name: '查看报告' })).toHaveAttribute('href', '/report/rpt-001');
    pickInTable('纯C源');
    expect(screen.getByRole('link', { name: '在报告中查看' })).toHaveAttribute('href', '/report/rpt-001#entity-e-2');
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
          body: expect.stringMatching(/"title":"分析案件 \d{4}-\d{2}-\d{2} \d{2}:\d{2}".*"analysisSnapshot"/),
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

    const save = screen.getByRole('button', { name: '保存为案件' });

    await act(async () => {
      fireEvent.click(save);
      fireEvent.click(save);
    });

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledWith(
        '/api/cases',
        expect.objectContaining({ method: 'POST' }),
      );
    });
    expect(postCount).toBe(1);
  });

  it('says why saving failed and lets the user try again', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('连接失败'); }));
    show(mockResultWithReport);

    fireEvent.click(screen.getByRole('button', { name: '保存为案件' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('案件保存失败');
    expect(screen.getByRole('button', { name: '保存为案件' })).toBeEnabled();
  });

  it('counts high-risk entities from evidence-linked entity risk levels', () => {
    show(mockResult);

    const list = screen.getByRole('list', { name: '高危实体' });
    expect(within(list).getAllByRole('button').map((item) => item.textContent)).toEqual(['user***@example.com 账号92%', '纯C源 黑话88%']);
    expect(screen.getByRole('heading', { name: '先查这 2 个高危实体' })).toBeInTheDocument();
  });

  it('shows the original sentence of a high-risk entity when it is clicked', () => {
    show(mockResult);

    fireEvent.click(within(screen.getByRole('list', { name: '高危实体' })).getByRole('button', { name: /纯C源/ }));

    expect(strip()).toHaveTextContent('材料 1');
    expect(strip()).toHaveTextContent('cleaned text ****');
    expect(useGraphStore.getState().selectedEntityId).toBe('e-2');
  });

  it('keeps the graph before the original sentence, the full entity table and the pager', () => {
    show(mockResultWithReport);

    const order = [screen.getByTestId('relation-graph-mock'), strip(), table(), screen.getByRole('navigation', { name: '上一步与下一步' })];
    for (const [i, element] of order.slice(1).entries()) {
      expect(order[i].compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('scrolls the full-table shortcut to the table area instead of the summary top', () => {
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;
    show(mockResult);

    const summary = section('先查这 2 个高危实体');
    fireEvent.click(within(summary).getByRole('button', { name: '查看完整实体表' }));

    expect(table()).not.toBeNull();
    expect(table()).not.toContainElement(summary);
    expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
    expect(scrollIntoViewMock.mock.contexts[0]).toBe(table());
  });

  it('uses the highest linked evidence risk level for multi-evidence entities', () => {
    show({
      ...mockResult,
      entities: [{ id: 'e-multi', type: 'account', valueMasked: 'acct_****_demo', confidence: 0.91, evidenceIds: ['ev-medium', 'ev-high'] }],
      relations: [],
      riskFindings: [
        { id: 'rf-medium', riskType: 'other', riskLevel: 'medium', confidence: 0.7, evidenceIds: ['ev-medium'] },
        { id: 'rf-high', riskType: 'fraud_traffic', riskLevel: 'high', confidence: 0.9, evidenceIds: ['ev-high'] },
      ],
    });

    expect(screen.getByRole('heading', { name: '先查这 1 个高危实体' })).toBeInTheDocument();
    expect(within(rows()[0]).getByText('高危')).toBeInTheDocument();
  });

  it('renders every entity in the table, the highest risk first', () => {
    show(mockResult);

    expect(names()).toEqual(['user***@example.com', '纯C源', 'Telegram']);
  });

  it('orders entities of the same risk by confidence, not by how many relations they have', () => {
    show({
      ...mockResult,
      entities: mockResult.entities.map((entity) => (entity.id === 'e-2' ? { ...entity, confidence: 0.99 } : entity)),
      relations: [{ ...mockResult.relations[0], sourceEntityId: 'e-1', targetEntityId: 'e-3' }],
    });

    expect(names()).toEqual(['纯C源', 'user***@example.com', 'Telegram']);
    const high = within(screen.getByRole('list', { name: '高危实体' })).getAllByRole('button');
    expect(high.map((item) => item.textContent)).toEqual([expect.stringContaining('纯C源'), expect.stringContaining('user***@example.com')]);
  });

  it('sorts the table by a column and turns the order around on the second click', () => {
    show(mockResult);

    const header = within(table()).getByRole('columnheader', { name: '置信度' });
    fireEvent.click(within(header).getByRole('button'));
    expect(names()).toEqual(['Telegram', 'user***@example.com', '纯C源']);
    expect(header).toHaveAttribute('aria-sort', 'descending');
    fireEvent.click(within(header).getByRole('button'));
    expect(names()).toEqual(['纯C源', 'user***@example.com', 'Telegram']);
    expect(header).toHaveAttribute('aria-sort', 'ascending');
  });

  it('filters the table by risk, relations and name, and can clear the filters', () => {
    show(mockResult);

    fireEvent.click(within(table()).getByRole('button', { name: '高危 2' }));
    expect(names()).toEqual(['user***@example.com', '纯C源']);
    fireEvent.click(within(table()).getByRole('button', { name: '没有关系 1' }));
    expect(names()).toEqual(['Telegram']);
    fireEvent.change(screen.getByLabelText('搜索实体表'), { target: { value: 'user' } });
    expect(within(table()).getByText('没有符合条件的实体。')).toBeInTheDocument();
    fireEvent.click(within(table()).getByRole('button', { name: '清除筛选' }));
    expect(names()).toHaveLength(3);
  });

  it('shows the first eight entities of a long table until asked for all', () => {
    show({ ...mockResult, entities: Array.from({ length: 12 }, (_, i) => ({ ...mockResult.entities[0], id: `e-${i + 1}` })) });

    expect(rows()).toHaveLength(8);
    fireEvent.click(within(table()).getByRole('button', { name: '显示全部 12 个' }));
    expect(rows()).toHaveLength(12);
  });

  it('says so when the material gave no entities', () => {
    show({ ...mockResult, entities: [], relations: [], riskFindings: [] });

    expect(within(table()).getByText('这批材料没有抽出实体。')).toBeInTheDocument();
    expect(screen.getByText('没有高危实体。')).toBeInTheDocument();
    expect(screen.getByText('这批材料没有得出风险结论。')).toBeInTheDocument();
  });

  it('says in one plain sentence why a phrase or an account is worth watching', () => {
    show(mockResult);

    pickInTable('纯C源');
    expect(strip()).toHaveTextContent('同样的说法在别的材料里再出现，可能是同一套话术。');
    pickInTable('user***@example.com');
    expect(strip()).toHaveTextContent('同一个账号在别的材料里再出现，多半是同一伙人在用。');
  });

  it('does not render unbacked entity status labels', () => {
    show(mockResult);

    expect(screen.queryByText('状态')).not.toBeInTheDocument();
    expect(screen.queryByText('分析中')).not.toBeInTheDocument();
    expect(screen.queryByText('已锁定')).not.toBeInTheDocument();
    expect(screen.queryByText('已确认')).not.toBeInTheDocument();
  });

  it('says which messages each entity comes from', () => {
    show({ ...mockResult, entities: [{ ...mockResult.entities[0], evidenceIds: ['ev-1', 'ev-2'] }, { ...mockResult.entities[2], evidenceIds: [] }] });

    expect(within(table()).getByRole('columnheader', { name: '出自' })).toBeInTheDocument();
    expect(within(rows()[0]).getByRole('cell', { name: '材料 1、2' })).toBeInTheDocument();
    expect(within(rows()[1]).getByRole('cell', { name: '没有出处' })).toBeInTheDocument();
  });

  it('selects the entity for the graph when its table row is clicked', () => {
    show(mockResult);

    pickInTable('user***@example.com');

    expect(useGraphStore.getState().selectedEntityId).toBe('e-1');
    expect(rows()[0]).toHaveClass('is-picked');
    expect(vi.mocked(RelationGraph).mock.lastCall![0].view).toMatchObject({ kind: 'entity', id: 'e-1' });
  });

  it('renders risk type distribution from real risk findings', () => {
    show(mockResult);

    expect(section('风险类型分布')).toHaveTextContent('诈骗引流');
    expect(section('风险类型分布')).toHaveTextContent('其他');
  });

  it('renders the timing from real agent steps only', () => {
    show(mockResult);

    const timing = section('用时 320 ms');
    expect(within(timing).getByText('合规清洗')).toBeInTheDocument();
    expect(within(timing).getByText('分类抽取')).toBeInTheDocument();
    expect(within(timing).queryByText('信息提取')).not.toBeInTheDocument();
    expect(within(timing).queryByText('风险识别')).not.toBeInTheDocument();
    expect(within(timing).queryByText('报告生成')).not.toBeInTheDocument();
  });

  it('shows the time of each step that passed, and says so for screen readers', () => {
    show(mockResult);

    const steps = within(section(/用时/)).getAllByRole('listitem');
    expect(steps).toHaveLength(2);
    expect(steps[0]).toHaveTextContent('120 ms');
    expect(steps[1]).toHaveTextContent('200 ms');
    for (const step of steps) expect(within(step).getByText('已通过')).toBeInTheDocument();
    expect(screen.queryByText(/未通过/)).toBeNull();
  });

  it('keeps the timing clear for mixed statuses', () => {
    show({
      ...mockResult,
      agentSteps: [
        mockResult.agentSteps[0],
        { ...mockResult.agentSteps[1], id: 'as-2', status: 'failed' },
        { ...mockResult.agentSteps[1], id: 'as-3', agentName: 'cluster_link', status: 'running' },
        { ...mockResult.agentSteps[1], id: 'as-4', agentName: 'report_qa', status: 'pending' },
      ],
    });

    const timing = section(/用时/);
    const steps = within(timing).getAllByRole('listitem').map((item) => item.textContent);
    expect(steps[0]).toContain('120 ms');
    expect(steps[1]).toMatch(/未通过$/);
    expect(steps[2]).toMatch(/执行中$/);
    expect(steps[3]).toMatch(/等待中$/);
    expect(within(timing).getByText('1 步未通过，结果可能不完整。')).toBeInTheDocument();
  });

  it('shows a step that took less than a millisecond as <1 ms, like the home page', () => {
    show({ ...mockResult, agentSteps: [{ ...mockResult.agentSteps[0], durationMs: 0 }, mockResult.agentSteps[1]] });
    expect(within(section('用时 200 ms')).getAllByRole('listitem')[0]).toHaveTextContent('<1 ms');
  });

  it('leaves the timing out when the result has no step records', () => {
    show({ ...mockResult, agentSteps: [] });
    expect(screen.queryByRole('heading', { name: /用时/ })).toBeNull();
  });

  it('says it is a cache hit when the report took milliseconds, so the time is not taken for a live call', () => {
    const steps = (durationMs: number) => (['compliance_clean', 'classify_extract', 'cluster_link', 'report_qa'] as const)
      .map((agentName) => ({ ...mockResult.agentSteps[0], id: agentName, agentName, durationMs }));
    const { unmount } = show({ ...mockResultWithReport, agentSteps: steps(5) });
    expect(screen.getByRole('heading', { name: '命中缓存，用时 20 ms' })).toBeInTheDocument();
    unmount();
    show({ ...mockResultWithReport, agentSteps: steps(1500) });
    expect(screen.getByRole('heading', { name: '用时 6.0 s' })).toBeInTheDocument();
  });

  it('does not claim a cache hit when the model was unavailable and the report is the fallback template', () => {
    show({
      ...mockResultWithReport,
      report: { ...mockResultWithReport.report!, sections: [{ heading: '摘要', body: '共发现 3 个实体、2 个风险点。', evidenceIds: [] }] },
      agentSteps: (['classify_extract', 'report_qa'] as const).map((agentName) => ({ ...mockResult.agentSteps[0], id: agentName, agentName, durationMs: 5 })),
    });

    expect(screen.getByRole('heading', { name: '用时 10 ms' })).toBeInTheDocument();
    expect(screen.getByText('规则写成，没有用大模型')).toBeInTheDocument();
    expect(screen.queryByText('大模型写，规则核对')).toBeNull();
  });

  /* ── hash-driven section entity highlighting ── */

  it('selects first matched entity when URL has #section-001 hash', async () => {
    show(mockResultWithReport, '#section-001');

    // section-001 evidenceIds=['ev-1'] matches e-1 (ev-1) and e-2 (ev-1)
    await waitFor(() => {
      expect(useGraphStore.getState().selectedEntityId).toBe('e-1');
    });
  });

  it('pins all entities matched by section evidenceIds', async () => {
    show(mockResultWithReport, '#section-002');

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
    show(mockResultWithReport, '#section-999');

    // No entity selected, page renders normally
    await waitFor(() => {
      expect(useGraphStore.getState().selectedEntityId).toBeNull();
      expect(useGraphStore.getState().pinnedEntityIds).toEqual([]);
    });
    expect(screen.getByRole('heading', { name: '分析看板' })).toBeInTheDocument();
  });

  it('shows the report section it was opened from, with all its entities circled', async () => {
    show(mockResultWithReport, '#section-002');

    await waitFor(() => expect(strip()).toHaveTextContent('报告里的「章节 02 Section 2」。Body 2'));
    expect(vi.mocked(RelationGraph).mock.lastCall![0].view!.entityIds).toEqual(new Set(['e-1', 'e-2', 'e-3']));
  });

  it('passes the whole result and the pick to RelationGraph', () => {
    show(mockResultWithReport);

    const props = vi.mocked(RelationGraph).mock.lastCall![0];
    expect(props.model.data).toMatchObject({
      entities: mockResult.entities,
      relations: mockResult.relations,
      evidenceItems: mockResult.evidenceItems,
    });
    expect(props.view).toMatchObject({ kind: 'finding', id: 'rf-1' });
    act(() => props.onPick('entity', 'e-3'));
    expect(strip()).toHaveTextContent('Telegram，平台，中危，95%。');
    act(() => props.onClear());
    expect(useGraphStore.getState().selectedEntityId).toBeNull();
  });
});
