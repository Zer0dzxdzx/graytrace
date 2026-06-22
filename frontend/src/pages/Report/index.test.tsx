import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { useAnalysisStore } from '../../store/analysisStore';
import type { AnalysisRunResult } from '../../api/analyze';
import * as markdownModule from './toMarkdown';
import * as printHtmlModule from './toPrintHtml';
import ReportPage from './index';

const { mockMessageSuccess } = vi.hoisted(() => ({
  mockMessageSuccess: vi.fn(),
}));

// Report uses App.useApp() to get a contextual message API (avoids the AntD
// v5 "Static function can not consume context" warning). Mock App so the hook
// returns our spy. Only stub what Report actually calls (message.success); if
// future code adds notification/modal usage, the missing key will fail loudly
// and force whoever added it to update this mock — that's the desired signal.
vi.mock('antd', async () => {
  const actual = await vi.importActual<typeof import('antd')>('antd');
  const FakeApp = Object.assign(
    function FakeApp({ children }: { children?: React.ReactNode }) {
      return children as JSX.Element;
    },
    {
      useApp: () => ({
        message: { success: mockMessageSuccess },
      }),
    },
  );
  return {
    ...actual,
    App: FakeApp as unknown as typeof actual.App,
  };
});

function setStore(reportData: unknown | null) {
  const store = useAnalysisStore.getState();
  if (reportData === null) {
    useAnalysisStore.setState({ lastResult: null, lastInput: null });
  } else {
    store.setResult([], reportData as AnalysisRunResult);
  }
}

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="current-path" data-path={`${location.pathname}${location.hash}`} />;
}

describe('ReportPage', () => {
  let _origContentWindowDesc: PropertyDescriptor | undefined;
  let _origContentDocumentDesc: PropertyDescriptor | undefined;

  beforeEach(() => {
    useAnalysisStore.setState({ lastResult: null, lastInput: null });
    mockMessageSuccess.mockReset();
    _origContentWindowDesc = Object.getOwnPropertyDescriptor(
      HTMLIFrameElement.prototype,
      'contentWindow',
    );
    _origContentDocumentDesc = Object.getOwnPropertyDescriptor(
      HTMLIFrameElement.prototype,
      'contentDocument',
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete (document as unknown as { execCommand?: unknown }).execCommand;
    if (_origContentWindowDesc) {
      Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', _origContentWindowDesc);
    } else {
      delete (HTMLIFrameElement.prototype as unknown as Record<string, unknown>).contentWindow;
    }
    if (_origContentDocumentDesc) {
      Object.defineProperty(HTMLIFrameElement.prototype, 'contentDocument', _origContentDocumentDesc);
    } else {
      delete (HTMLIFrameElement.prototype as unknown as Record<string, unknown>).contentDocument;
    }
  });

  function renderPage(id: string) {
    const routeId = id === '001' ? 'report-001' : id;
    return render(
      <MemoryRouter initialEntries={[`/report/${routeId}`]}>
        <LocationProbe />
        <Routes>
          <Route path="/report/:id" element={<ReportPage />} />
          <Route path="/dashboard" element={<div>dashboard route</div>} />
        </Routes>
      </MemoryRouter>,
    );
  }

  function renderPageWithHash(id: string, hash: string) {
    return render(
      <MemoryRouter initialEntries={[`/report/${id}${hash}`]}>
        <LocationProbe />
        <Routes>
          <Route path="/report/:id" element={<ReportPage />} />
          <Route path="/dashboard" element={<div>dashboard route</div>} />
        </Routes>
      </MemoryRouter>,
    );
  }

  function renderPageWithRouteState(id: string, state: Record<string, unknown>) {
    return render(
      <MemoryRouter initialEntries={[{ pathname: `/report/${id}`, state }]}>
        <LocationProbe />
        <Routes>
          <Route path="/report/:id" element={<ReportPage />} />
          <Route path="/dashboard" element={<div>dashboard route</div>} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it('shows empty state when no analysis result exists', () => {
    renderPage('001');
    expect(screen.getByText('当前浏览器没有报告缓存')).toBeInTheDocument();
    expect(screen.getByText(/report-001/)).toBeInTheDocument();
    expect(screen.getByText(/本地状态中没有可核对的报告/)).toBeInTheDocument();
  });

  it('renders report from route state when browser store is empty', () => {
    renderPageWithRouteState('report-state-001', {
      analysisSnapshot: {
        cleanIntels: [],
        entities: [],
        relations: [],
        riskFindings: [],
        evidenceItems: [
          {
            id: 'ev-1',
            quoteMasked: '加 wx_****abc',
            evidenceType: 'source_quote',
            sourceIntelId: 'intel-1',
            createdAt: '2026-06-04T08:00:00Z',
          },
        ],
        agentSteps: [],
        report: {
          id: 'report-state-001',
          title: '复核态报告',
          sections: [{ heading: '结论', body: '存在风险', evidenceIds: ['ev-1'] }],
          evidenceIds: ['ev-1'],
          qualityIssues: [],
          createdAt: '2026-06-04T08:00:00Z',
        },
      },
      reviewDecisions: [
        { targetType: 'entity', targetId: 'entity-1', decision: 'approved', note: '证据充分' },
      ],
    });

    expect(screen.getByText('复核态报告')).toBeInTheDocument();
    expect(screen.getByText(/存在风险/)).toBeInTheDocument();
    expect(screen.queryByText(/加 wx_\*\*\*\*abc/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('展开证据详情'));

    expect(screen.getByText(/加 wx_\*\*\*\*abc/)).toBeInTheDocument();
  });

  it('prefers route-state snapshot over stale browser store data', () => {
    const toMarkdownSpy = vi
      .spyOn(markdownModule, 'toMarkdown')
      .mockReturnValue('# exported');
    const createObjectURL = vi.fn(() => 'blob:report');
    const revokeObjectURL = vi.fn();
    const click = vi.fn();
    const originalCreateElement = document.createElement.bind(document);
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL,
      revokeObjectURL,
    });
    vi.spyOn(document, 'createElement').mockImplementation((tagName, options) => {
      const element = originalCreateElement(tagName, options);
      if (tagName.toLowerCase() === 'a') {
        element.click = click;
      }
      return element;
    });

    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-store-001',
        title: '缓存态报告',
        sections: [
          { heading: '缓存章节', body: '这是浏览器缓存里的旧分析。', evidenceIds: [] },
        ],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2026-06-04T08:00:00Z',
      },
    });

    renderPageWithRouteState('report-store-001', {
      analysisSnapshot: {
        cleanIntels: [],
        entities: [
          { id: 'case-entity-1', type: 'account', valueMasked: 'wx_****case', confidence: 0.91, evidenceIds: [] },
        ],
        relations: [],
        riskFindings: [],
        evidenceItems: [],
        agentSteps: [],
        report: {
          id: 'report-store-001',
          title: '路由态案件报告',
          sections: [
            { heading: '案件章节', body: '这是案件快照里的复核对象。', evidenceIds: [] },
          ],
          evidenceIds: [],
          qualityIssues: [],
          createdAt: '2026-06-04T08:00:00Z',
        },
      },
      reviewDecisions: [
        { targetType: 'entity', targetId: 'case-entity-1', decision: 'approved', note: '案件实体已复核' },
      ],
    });

    expect(screen.getByText('路由态案件报告')).toBeInTheDocument();
    expect(screen.getByText(/这是案件快照里的复核对象/)).toBeInTheDocument();
    expect(screen.queryByText('缓存态报告')).toBeNull();
    expect(screen.queryByText(/这是浏览器缓存里的旧分析/)).toBeNull();

    fireEvent.click(screen.getByLabelText('导出 Markdown'));

    expect(toMarkdownSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        entities: [
          { id: 'case-entity-1', type: 'account', valueMasked: 'wx_****case', confidence: 0.91, evidenceIds: [] },
        ],
        reviewDecisions: [
          { targetType: 'entity', targetId: 'case-entity-1', decision: 'approved', note: '案件实体已复核' },
        ],
      }),
    );
    expect(createObjectURL).toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
  });

  it('exports PDF from route-state snapshot with review decisions', async () => {
    const toPrintHtmlSpy = vi
      .spyOn(printHtmlModule, 'toPrintHtml')
      .mockReturnValue('<html><body>printed</body></html>');
    const printFn = vi.fn();
    const writeFn = vi.fn();
    const closeFn = vi.fn();
    const addEventListenerFn = vi.fn();
    const focusFn = vi.fn();

    // Stub iframe contentWindow before React renders, so the real createElement
    // path isn't broken.
    const cwStub = {
      document: { write: writeFn, close: closeFn },
      print: printFn,
      focus: focusFn,
      addEventListener: addEventListenerFn,
    };
    Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
      configurable: true,
      get: () => cwStub as unknown as Window,
    });
    Object.defineProperty(HTMLIFrameElement.prototype, 'contentDocument', {
      configurable: true,
      get: () => null,
    });

    const createElementSpy = vi.spyOn(document, 'createElement');
    const appendChildSpy = vi.spyOn(document.body, 'appendChild');

    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-pdf-001',
        title: '缓存态报告',
        sections: [],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2026-06-04T08:00:00Z',
      },
    });

    renderPageWithRouteState('report-pdf-001', {
      analysisSnapshot: {
        cleanIntels: [],
        entities: [
          { id: 'case-entity-1', type: 'account', valueMasked: 'wx_****case', confidence: 0.91, evidenceIds: [] },
        ],
        relations: [],
        riskFindings: [],
        evidenceItems: [],
        agentSteps: [],
        report: {
          id: 'report-pdf-001',
          title: '路由态案件报告',
          sections: [],
          evidenceIds: [],
          qualityIssues: [],
          createdAt: '2026-06-04T08:00:00Z',
        },
      },
      reviewDecisions: [
        { targetType: 'entity', targetId: 'case-entity-1', decision: 'approved', note: '案件实体已复核' },
      ],
    });

    fireEvent.click(screen.getByLabelText('导出 PDF'));

    expect(toPrintHtmlSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        entities: [
          { id: 'case-entity-1', type: 'account', valueMasked: 'wx_****case', confidence: 0.91, evidenceIds: [] },
        ],
        reviewDecisions: [
          { targetType: 'entity', targetId: 'case-entity-1', decision: 'approved', note: '案件实体已复核' },
        ],
      }),
    );
    expect(createElementSpy).toHaveBeenCalledWith('iframe');
    expect(appendChildSpy).toHaveBeenCalled();
    expect(writeFn).toHaveBeenCalledWith(expect.stringContaining('<html><body>printed</body></html>'));
    expect(closeFn).toHaveBeenCalled();
    expect(focusFn).toHaveBeenCalled();
    expect(addEventListenerFn).toHaveBeenCalledWith('afterprint', expect.any(Function));
    // print() 现在 defer 一拍执行（先让成功 toast 绘制），等待其被调用。
    await waitFor(() => expect(printFn).toHaveBeenCalled());
  });

  it('shows empty state when result has no report', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: null,
      qualityIssues: [],
    });
    renderPage('001');
    expect(screen.getByText('未找到分析报告')).toBeInTheDocument();
    expect(screen.getByText('返回看板')).toBeInTheDocument();
  });

  it('renders artifact page header while keeping report title separate', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [
          { heading: '情报概要', body: '这是测试报告内容。', evidenceIds: [] },
        ],
        evidenceIds: [],
        qualityIssues: [
          { id: 'qi-1', type: 'no_evidence', severity: 'critical', message: '缺少证据支撑', evidenceIds: [] },
          { id: 'qi-2', type: 'over_inference', severity: 'warning', message: '推断超出范围', evidenceIds: [] },
          { id: 'qi-3', type: 'sensitive_leak', severity: 'info', message: '脱敏检查通过', evidenceIds: [] },
        ],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });
    renderPage('001');
    expect(screen.getByText('研判报告与对抗方案')).toBeInTheDocument();
    expect(screen.getByText('结构化研判报告，所有结论绑定证据，质检层标记无证据/敏感泄漏')).toBeInTheDocument();
    expect(screen.getByText('测试报告')).toBeInTheDocument();
  });

  it('displays report title from store data', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });
    renderPage('001');
    expect(screen.getByText('测试报告')).toBeInTheDocument();
  });

  it('copies the full report id even when the overview shows a shortened id', () => {
    const fullReportId = 'report-0123456789abcdef';
    let copiedText = '';
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: vi.fn((command: string) => {
        if (command === 'copy') {
          copiedText = window.getSelection()?.toString() ?? '';
        }
        return true;
      }),
    });

    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: fullReportId,
        title: '测试报告',
        sections: [],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });

    renderPage(fullReportId);

    expect(screen.getByText('report-0…cdef')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /copy|复制/i }));

    expect(copiedText).toBe(fullReportId);
  });

  it('uses explicit evidence metrics in the report overview', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [
        { id: 'ev-1', quoteMasked: '证据 1', evidenceType: 'source_quote', sourceIntelId: 'intel-1', createdAt: '2025-01-01T00:00:00Z' },
        { id: 'ev-2', quoteMasked: '证据 2', evidenceType: 'source_quote', sourceIntelId: 'intel-2', createdAt: '2025-01-01T00:00:00Z' },
      ],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [
          { heading: '情报概要', body: '第一段。', evidenceIds: ['ev-1'] },
          { heading: '风险分析', body: '第二段。', evidenceIds: ['ev-1', 'ev-2'] },
        ],
        evidenceIds: ['ev-1', 'ev-2'],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });

    renderPage('001');

    expect(screen.getByText('唯一证据数')).toBeInTheDocument();
    expect(screen.getByText('2 条')).toBeInTheDocument();
    expect(screen.getByText('证据引用次数')).toBeInTheDocument();
    expect(screen.getByText('3 次')).toBeInTheDocument();
    expect(screen.queryByText('证据总数')).toBeNull();
  });

  it('renders numbered business section headings', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [
          { heading: '情报概要', body: '第一段。', evidenceIds: [] },
          { heading: '风险分析', body: '第二段。', evidenceIds: [] },
        ],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });

    renderPage('001');

    expect(screen.getByLabelText('报告章节标题：章节 01 · 情报概要')).toBeInTheDocument();
    expect(screen.getByLabelText('报告章节标题：章节 02 · 风险分析')).toBeInTheDocument();
  });

  it('shows an evidence-bound disposal plan before the long evidence chain', () => {
    setStore({
      cleanIntels: [],
      entities: [
        { id: 'entity-1', type: 'account', valueMasked: 'wx_****case', confidence: 0.91, evidenceIds: ['ev-1'] },
        { id: 'entity-2', type: 'link', valueMasked: 'https://****', confidence: 0.9, evidenceIds: ['ev-1'] },
      ],
      relations: [],
      riskFindings: [
        { id: 'risk-1', riskType: 'fraud_traffic', riskLevel: 'high', confidence: 0.9, evidenceIds: ['ev-1'] },
      ],
      evidenceItems: [
        {
          id: 'ev-1',
          quoteMasked: '加 wx_****case 进群',
          evidenceType: 'source_quote',
          sourceIntelId: 'intel-1',
          createdAt: '2026-06-04T08:00:00Z',
        },
      ],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [
          { heading: '风险摘要', body: '存在引流风险。', evidenceIds: ['ev-1'] },
        ],
        evidenceIds: ['ev-1'],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });
    renderPage('001');

    expect(screen.getByText('对抗方案清单')).toBeInTheDocument();
    expect(screen.getByText('优先复核高危引流链路')).toBeInTheDocument();
    expect(screen.getByText('核查并处置关联账号')).toBeInTheDocument();
    expect(screen.getByText('隔离并监控引流入口')).toBeInTheDocument();
    expect(screen.getAllByText('证据 ev-1').length).toBeGreaterThanOrEqual(1);
  });

  it('displays report section body as plain text', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [
          { heading: '情报概要', body: '这是测试报告内容。', evidenceIds: [] },
        ],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });
    renderPage('001');
    expect(screen.getByText(/这是测试报告内容/)).toBeInTheDocument();
  });

  it('keeps section evidence details collapsed until the analyst expands them', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [
        { id: 'ev-1', quoteMasked: '证据原文片段1', evidenceType: 'source_quote', sourceIntelId: 'intel-1', createdAt: '2025-01-01T00:00:00Z' },
        { id: 'ev-2', quoteMasked: '证据原文片段2', evidenceType: 'derived', sourceIntelId: 'intel-2', createdAt: '2025-01-01T00:00:00Z' },
      ],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [
          { heading: '情报概要', body: '这是测试报告内容。', evidenceIds: ['ev-1'] },
          { heading: '风险分析', body: '发现高风险账号。', evidenceIds: ['ev-2'] },
        ],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });
    renderPage('001');
    expect(screen.getByLabelText('报告章节标题：章节 01 · 情报概要')).toBeInTheDocument();
    expect(screen.getByLabelText('报告章节标题：章节 02 · 风险分析')).toBeInTheDocument();
    expect(screen.queryByText(/证据原文片段1/)).not.toBeInTheDocument();
    expect(screen.queryByText(/证据原文片段2/)).not.toBeInTheDocument();
    expect(screen.getAllByText('展开证据详情').length).toBe(2);

    fireEvent.click(screen.getAllByText('展开证据详情')[0]);

    expect(screen.getByText(/证据原文片段1/)).toBeInTheDocument();
    expect(screen.queryByText(/证据原文片段2/)).not.toBeInTheDocument();
  });

  it('resets expanded evidence details when switching to another report in the same view', () => {
    const firstReport: AnalysisRunResult = {
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [
        { id: 'ev-1', quoteMasked: '第一份报告证据原文', evidenceType: 'source_quote', sourceIntelId: 'intel-1', createdAt: '2025-01-01T00:00:00Z' },
      ],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '第一份报告',
        sections: [
          { heading: '情报概要', body: '第一份报告内容。', evidenceIds: ['ev-1'] },
        ],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
    };
    const secondReport: AnalysisRunResult = {
      ...firstReport,
      evidenceItems: [
        { id: 'ev-2', quoteMasked: '第二份报告证据原文', evidenceType: 'source_quote', sourceIntelId: 'intel-2', createdAt: '2025-01-02T00:00:00Z' },
      ],
      report: {
        id: 'report-002',
        title: '第二份报告',
        sections: [
          { heading: '情报概要', body: '第二份报告内容。', evidenceIds: ['ev-2'] },
        ],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-01-02T00:00:00Z',
      },
    };
    setStore(firstReport);
    render(
      <MemoryRouter initialEntries={['/report/report-001']}>
        <Link to="/report/report-002" onClick={() => setStore(secondReport)}>
          切换报告
        </Link>
        <Routes>
          <Route path="/report/:id" element={<ReportPage />} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('展开证据详情'));
    expect(screen.getByText(/第一份报告证据原文/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: '切换报告' }));

    expect(screen.getByText(/第二份报告内容/)).toBeInTheDocument();
    expect(screen.queryByText(/第二份报告证据原文/)).not.toBeInTheDocument();
    expect(screen.getByText('展开证据详情')).toBeInTheDocument();
  });

  it('renders evidence count badge beside each report section heading', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [
        { id: 'ev-1', quoteMasked: '证据原文片段1', evidenceType: 'source_quote', sourceIntelId: 'intel-1', createdAt: '2025-01-01T00:00:00Z' },
        { id: 'ev-2', quoteMasked: '证据原文片段2', evidenceType: 'derived', sourceIntelId: 'intel-2', createdAt: '2025-01-01T00:00:00Z' },
      ],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [
          { heading: '风险摘要', body: '测试内容', evidenceIds: ['ev-1', 'ev-2'] },
        ],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });
    renderPage('001');
    expect(screen.getByText('证据 2 条')).toBeInTheDocument();
  });

  it('counts only resolvable evidence ids and marks missing evidence ids', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [
        { id: 'ev-1', quoteMasked: '证据原文片段1', evidenceType: 'source_quote', sourceIntelId: 'intel-1', createdAt: '2025-01-01T00:00:00Z' },
      ],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [
          { heading: '风险摘要', body: '测试内容', evidenceIds: ['ev-1', 'missing-ev'] },
        ],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });
    renderPage('001');
    expect(screen.getByText('证据 1 条')).toBeInTheDocument();
    expect(screen.getByText('缺失证据 1 条')).toBeInTheDocument();
    expect(screen.queryByText(/证据原文片段1/)).not.toBeInTheDocument();
  });

  it('renders qualityIssues section heading', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [],
        evidenceIds: [],
        qualityIssues: [
          { id: 'qi-1', type: 'no_evidence', severity: 'critical', message: '缺少证据支撑', evidenceIds: [] },
        ],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });
    renderPage('001');
    expect(screen.getAllByText('质检问题').length).toBeGreaterThanOrEqual(1);
  });

  it('renders critical quality issue message', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [],
        evidenceIds: [],
        qualityIssues: [
          { id: 'qi-1', type: 'no_evidence', severity: 'critical', message: '缺少证据支撑', evidenceIds: [] },
        ],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });
    renderPage('001');
    expect(screen.getByText('缺少证据支撑')).toBeInTheDocument();
  });

  it('renders warning quality issue message', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [],
        evidenceIds: [],
        qualityIssues: [
          { id: 'qi-2', type: 'over_inference', severity: 'warning', message: '推断超出范围', evidenceIds: [] },
        ],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });
    renderPage('001');
    expect(screen.getByText('推断超出范围')).toBeInTheDocument();
  });

  it('renders info quality issue message', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [],
        evidenceIds: [],
        qualityIssues: [
          { id: 'qi-3', type: 'sensitive_leak', severity: 'info', message: '脱敏检查通过', evidenceIds: [] },
        ],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });
    renderPage('001');
    expect(screen.getByText('脱敏检查通过')).toBeInTheDocument();
  });

  it('renders critical issue with error Alert type', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [],
        evidenceIds: [],
        qualityIssues: [
          { id: 'qi-1', type: 'no_evidence', severity: 'critical', message: '缺少证据支撑', evidenceIds: [] },
        ],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });
    renderPage('001');
    const errorAlerts = document.querySelectorAll('.ant-alert-error');
    const hasCriticalMessage = Array.from(errorAlerts).some(
      (el) => el.textContent?.includes('缺少证据支撑'),
    );
    expect(hasCriticalMessage).toBe(true);
  });

  it('renders warning issue with warning Alert type', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [],
        evidenceIds: [],
        qualityIssues: [
          { id: 'qi-2', type: 'over_inference', severity: 'warning', message: '推断超出范围', evidenceIds: [] },
        ],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });
    renderPage('001');
    const warningAlerts = document.querySelectorAll('.ant-alert-warning');
    const hasWarningMessage = Array.from(warningAlerts).some(
      (el) => el.textContent?.includes('推断超出范围'),
    );
    expect(hasWarningMessage).toBe(true);
  });

  it('hides evidence cards inside report sections until explicitly expanded', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [
        { id: 'ev-1', quoteMasked: '证据原文片段1', evidenceType: 'source_quote', sourceIntelId: 'intel-1', createdAt: '2025-01-01T00:00:00Z' },
        { id: 'ev-2', quoteMasked: '证据原文片段2', evidenceType: 'derived', sourceIntelId: 'intel-2', createdAt: '2025-01-01T00:00:00Z' },
        { id: 'ev-3', quoteMasked: '证据原文片段3', evidenceType: 'source_quote', sourceIntelId: 'intel-3', createdAt: '2025-01-01T00:00:00Z' },
      ],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [
          { heading: '风险摘要', body: '测试内容', evidenceIds: ['ev-1', 'ev-2'] },
        ],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });
    renderPage('001');
    expect(screen.getByText('证据 2 条')).toBeInTheDocument();
    expect(screen.queryByText(/证据原文片段1/)).toBeNull();
    expect(screen.queryByText(/证据原文片段2/)).toBeNull();
    expect(screen.queryByText(/证据原文片段3/)).toBeNull();

    fireEvent.click(screen.getByText('展开证据详情'));

    expect(screen.getByText(/证据原文片段1/)).toBeInTheDocument();
    expect(screen.getByText(/证据原文片段2/)).toBeInTheDocument();
    expect(screen.queryByText(/证据原文片段3/)).toBeNull();
  });

  it('does not render evidence block when section has no evidenceIds', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [
        { id: 'ev-1', quoteMasked: '证据原文片段1', evidenceType: 'source_quote', sourceIntelId: 'intel-1', createdAt: '2025-01-01T00:00:00Z' },
      ],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [
          { heading: '风险摘要', body: '无证据的章节', evidenceIds: [] },
        ],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });
    renderPage('001');
    expect(screen.getByText(/无证据的章节/)).toBeInTheDocument();
    expect(screen.queryByText(/证据原文片段1/)).toBeNull();
  });

  it('displays createdAt in zh-CN format when report has createdAt', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-06-15T08:30:00Z',
      },
      qualityIssues: [],
    });
    renderPage('001');
    expect(screen.getByText(/2025\/6\/15/)).toBeInTheDocument();
  });

  it('renders info issue with info Alert type', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [],
        evidenceIds: [],
        qualityIssues: [
          { id: 'qi-3', type: 'sensitive_leak', severity: 'info', message: '脱敏检查通过', evidenceIds: [] },
        ],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });
    renderPage('001');
    const infoAlerts = document.querySelectorAll('.ant-alert-info');
    const hasInfoMessage = Array.from(infoAlerts).some(
      (el) => el.textContent?.includes('脱敏检查通过'),
    );
    expect(hasInfoMessage).toBe(true);
  });

  it('renders section-level quality badge when issue has sectionId', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [
          { heading: '风险分析', body: '发现高风险账号。', evidenceIds: [] },
        ],
        evidenceIds: [],
        qualityIssues: [
          { id: 'qi-1', type: 'sensitive_leak', severity: 'critical', message: '含未脱敏手机号', evidenceIds: [], sectionId: 'section-001' },
        ],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });
    renderPage('001');
    const sensitiveLeakBadges = screen
      .getAllByText(/敏感泄漏/)
      .filter((element) => element.className.includes('ant-tag'));
    expect(sensitiveLeakBadges).toHaveLength(1);
  });

  it('shows not found when route id does not match the current report id', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });
    renderPage('other-report');
    expect(screen.getByText('未找到 ID 对应的分析报告')).toBeInTheDocument();
  });

  // --- hash anchor scrolling: #entity-{entityId} ---

  it('scrolls to matching section when hash #entity-{validId} points to entity with matching evidence', () => {
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    setStore({
      cleanIntels: [],
      entities: [
        { id: 'ent-1', type: 'account', valueMasked: 'user***', confidence: 0.9, evidenceIds: ['ev-1', 'ev-2'] },
      ],
      relations: [],
      riskFindings: [],
      evidenceItems: [
        { id: 'ev-1', quoteMasked: '证据1', evidenceType: 'source_quote', sourceIntelId: 'intel-1', createdAt: '2025-01-01T00:00:00Z' },
        { id: 'ev-2', quoteMasked: '证据2', evidenceType: 'source_quote', sourceIntelId: 'intel-1', createdAt: '2025-01-01T00:00:00Z' },
      ],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [
          { heading: '情报概要', body: '第一段。', evidenceIds: ['ev-1', 'ev-2'] },
          { heading: '风险分析', body: '第二段。', evidenceIds: [] },
        ],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });

    renderPageWithHash('report-001', '#entity-ent-1');

    // section card has correct id attribute
    const sectionCard = document.getElementById('section-001');
    expect(sectionCard).not.toBeNull();

    // scrollIntoView was called on the matching section
    expect(scrollIntoViewMock).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
  });

  it('does not crash when entity exists but has no matching section', () => {
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    setStore({
      cleanIntels: [],
      entities: [
        { id: 'ent-1', type: 'account', valueMasked: 'user***', confidence: 0.9, evidenceIds: ['ev-99'] },
      ],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [
          { heading: '情报概要', body: '第一段。', evidenceIds: ['ev-1'] },
        ],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });

    // should not throw
    expect(() => renderPageWithHash('report-001', '#entity-ent-1')).not.toThrow();
    expect(scrollIntoViewMock).not.toHaveBeenCalled();
  });

  it('renders normally when no hash is present', () => {
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    setStore({
      cleanIntels: [],
      entities: [
        { id: 'ent-1', type: 'account', valueMasked: 'user***', confidence: 0.9, evidenceIds: ['ev-1'] },
      ],
      relations: [],
      riskFindings: [],
      evidenceItems: [
        { id: 'ev-1', quoteMasked: '证据1', evidenceType: 'source_quote', sourceIntelId: 'intel-1', createdAt: '2025-01-01T00:00:00Z' },
      ],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [
          { heading: '情报概要', body: '第一段。', evidenceIds: ['ev-1'] },
        ],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });

    renderPage('report-001');

    expect(screen.getByLabelText('报告章节标题：章节 01 · 情报概要')).toBeInTheDocument();
    expect(scrollIntoViewMock).not.toHaveBeenCalled();
  });

  // --- "在图谱中查看" button ---

  it('navigates to /dashboard#section-XXX when "在图谱中查看" button is clicked', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [
        { id: 'ev-1', quoteMasked: '证据1', evidenceType: 'source_quote', sourceIntelId: 'intel-1', createdAt: '2025-01-01T00:00:00Z' },
      ],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [
          { heading: '情报概要', body: '第一段。', evidenceIds: ['ev-1'] },
        ],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });

    renderPage('report-001');

    const button = screen.getByText('在图谱中查看');
    expect(button).toBeInTheDocument();

    fireEvent.click(button);
    expect(screen.getByTestId('current-path')).toHaveAttribute('data-path', '/dashboard#section-001');
  });

  it('hides "在图谱中查看" button when section has no evidenceIds', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [
          { heading: '无证据章节', body: '没有证据的章节。', evidenceIds: [] },
        ],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });

    renderPage('report-001');

    expect(screen.queryByText('在图谱中查看')).toBeNull();
  });

  // --- section-level no-evidence warning ---

  it('shows section-level warning alert when section has no_evidence issue', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [
          { heading: '风险分析', body: '该账号涉嫌诈骗。建议立即封禁。暂无其他风险。', evidenceIds: [] },
        ],
        evidenceIds: [],
        qualityIssues: [
          { id: 'qi-1', type: 'no_evidence', severity: 'warning', message: '缺少证据支撑', evidenceIds: [], sectionId: 'section-001' },
        ],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });

    renderPage('report-001');

    // Section-level warning alert shown, not per-sentence red highlights
    expect(screen.getByText('章节级问题提示')).toBeInTheDocument();
    // Body text still renders normally
    expect(screen.getByText(/该账号涉嫌诈骗/)).toBeInTheDocument();
  });

  it('renders plain text without alert when section has no no_evidence issue', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [
          { heading: '风险分析', body: '该账号涉嫌诈骗。建议立即封禁。', evidenceIds: [] },
        ],
        evidenceIds: [],
        qualityIssues: [
          { id: 'qi-2', type: 'over_inference', severity: 'warning', message: '推断超出范围', evidenceIds: [], sectionId: 'section-001' },
        ],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });

    renderPage('report-001');

    // No section-level no_evidence alert
    expect(screen.queryByText('章节级问题提示')).toBeNull();
    // Body text still renders normally
    expect(screen.getByText(/该账号涉嫌诈骗/)).toBeInTheDocument();
  });

  // ── Export Buttons ────────────────────────────────────

  it('renders export markdown button when report exists', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });
    renderPage('001');

    expect(screen.getByLabelText('导出 Markdown')).toBeInTheDocument();
  });

  it('passes route-state review decisions into markdown export', () => {
    const toMarkdownSpy = vi
      .spyOn(markdownModule, 'toMarkdown')
      .mockReturnValue('# exported');
    const createObjectURL = vi.fn(() => 'blob:report');
    const revokeObjectURL = vi.fn();
    const click = vi.fn();
    const originalCreateElement = document.createElement.bind(document);
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL,
      revokeObjectURL,
    });
    vi.spyOn(document, 'createElement').mockImplementation((tagName, options) => {
      const element = originalCreateElement(tagName, options);
      if (tagName.toLowerCase() === 'a') {
        element.click = click;
      }
      return element;
    });

    renderPageWithRouteState('report-state-001', {
      analysisSnapshot: {
        cleanIntels: [],
        entities: [],
        relations: [],
        riskFindings: [],
        evidenceItems: [
          {
            id: 'ev-1',
            quoteMasked: '加 wx_****abc',
            evidenceType: 'source_quote',
            sourceIntelId: 'intel-1',
            createdAt: '2026-06-04T08:00:00Z',
          },
        ],
        agentSteps: [],
        report: {
          id: 'report-state-001',
          title: '复核态报告',
          sections: [{ heading: '结论', body: '存在风险', evidenceIds: ['ev-1'] }],
          evidenceIds: ['ev-1'],
          qualityIssues: [],
          createdAt: '2026-06-04T08:00:00Z',
        },
      },
      reviewDecisions: [
        { targetType: 'entity', targetId: 'entity-1', decision: 'approved', note: '证据充分' },
      ],
    });

    fireEvent.click(screen.getByLabelText('导出 Markdown'));

    expect(toMarkdownSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        reviewDecisions: [
          { targetType: 'entity', targetId: 'entity-1', decision: 'approved', note: '证据充分' },
        ],
      }),
    );
    expect(createObjectURL).toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
  });

  it('renders print button when report exists', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });
    renderPage('001');

    expect(screen.getByLabelText('导出 PDF')).toBeInTheDocument();
  });

  it('does not render export buttons when no report', () => {
    renderPage('001');

    expect(screen.queryByLabelText('导出 Markdown')).toBeNull();
    expect(screen.queryByLabelText('导出 PDF')).toBeNull();
  });

  it('does not render export buttons when report is null', () => {
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: null,
      qualityIssues: [],
    });
    renderPage('001');

    expect(screen.queryByLabelText('导出 Markdown')).toBeNull();
    expect(screen.queryByLabelText('导出 PDF')).toBeNull();
  });

  it('shows success toast when exporting Markdown', () => {
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:report'),
      revokeObjectURL: vi.fn(),
    });
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });
    renderPage('001');

    fireEvent.click(screen.getByLabelText('导出 Markdown'));

    expect(mockMessageSuccess).toHaveBeenCalledWith('Markdown 报告已导出');
  });

  it('shows success toast when exporting PDF', () => {
    const cwStub = {
      document: { write: vi.fn(), close: vi.fn() },
      print: vi.fn(),
      focus: vi.fn(),
      addEventListener: vi.fn(),
    };
    Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
      configurable: true,
      get: () => cwStub as unknown as Window,
    });
    Object.defineProperty(HTMLIFrameElement.prototype, 'contentDocument', {
      configurable: true,
      get: () => null,
    });
    setStore({
      cleanIntels: [],
      entities: [],
      relations: [],
      riskFindings: [],
      evidenceItems: [],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
      qualityIssues: [],
    });
    renderPage('001');

    fireEvent.click(screen.getByLabelText('导出 PDF'));

    expect(mockMessageSuccess).toHaveBeenCalledWith('正在打开打印窗口，请选择"另存为 PDF"完成导出');
  });
});
