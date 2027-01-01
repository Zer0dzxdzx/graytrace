import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { SAMPLE } from '../../components/RelationGraph/fixtures';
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
  let origContentWindowDesc: PropertyDescriptor | undefined;
  let origContentDocumentDesc: PropertyDescriptor | undefined;

  beforeEach(() => {
    useAnalysisStore.setState({ lastResult: null, lastInput: null });
    mockMessageSuccess.mockReset();
    origContentWindowDesc = Object.getOwnPropertyDescriptor(
      HTMLIFrameElement.prototype,
      'contentWindow',
    );
    origContentDocumentDesc = Object.getOwnPropertyDescriptor(
      HTMLIFrameElement.prototype,
      'contentDocument',
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete (document as unknown as { execCommand?: unknown }).execCommand;
    if (origContentWindowDesc) {
      Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', origContentWindowDesc);
    } else {
      delete (HTMLIFrameElement.prototype as unknown as Record<string, unknown>).contentWindow;
    }
    if (origContentDocumentDesc) {
      Object.defineProperty(HTMLIFrameElement.prototype, 'contentDocument', origContentDocumentDesc);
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

    fireEvent.click(screen.getByRole('button', { name: '导出 Markdown' }));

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

    fireEvent.click(screen.getByRole('button', { name: /导出 PDF/ }));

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
    expect(screen.getByRole('heading', { level: 1, name: '研判报告' })).toBeInTheDocument();
    expect(screen.getByText('每条结论都连到原文。没有依据、说得太满或漏了敏感信息的，质检会标出来。')).toBeInTheDocument();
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

    expect(screen.getByText('证据数量')).toBeInTheDocument();
    expect(screen.getByText('留下 2 条，报告引用 2 条，写进各章 2 条')).toBeInTheDocument();
    expect(screen.queryByText('证据总数')).toBeNull();
  });

  it('opens with the most serious finding, and names each chapter after its message, finding and level', () => {
    const chapterOf = (id: string) => ({ heading: '风险摘要', body: `依据 ${id}。`, evidenceIds: [id] });
    setStore({ ...SAMPLE, report: { ...SAMPLE.report!, sections: [chapterOf('ev-2'), chapterOf('ev-1')] } });
    renderPage('rpt-1');

    expect(screen.getByText('1 条高危：诈骗引流，材料 1，80%。另外 1 条中危。')).toBeInTheDocument();
    const chapters = screen.getAllByRole('heading', { level: 3, name: /^报告章节标题/ }).map((heading) => heading.closest('article, section, [id^="section-"]')!);
    expect(chapters.map((chapter) => chapter.id)).toEqual(['section-002', 'section-001']);
    expect(chapters[0]).toHaveTextContent('材料 1诈骗引流高危 80%');
    expect(chapters[1]).toHaveTextContent('材料 2其他中危 95%');
  });

  it('leaves a rejected finding out of the opening sentence and the plan, and marks its chapter', () => {
    const chapterOf = (id: string) => ({ heading: '风险摘要', body: `依据 ${id}。`, evidenceIds: [id] });
    const snapshot = { ...SAMPLE, report: { ...SAMPLE.report!, sections: [chapterOf('ev-1'), chapterOf('ev-2')] } };
    renderPageWithRouteState('rpt-1', {
      analysisSnapshot: snapshot,
      reviewDecisions: [{ targetType: 'risk', targetId: 'rf-2', decision: 'rejected' }, { targetType: 'risk', targetId: 'rf-1', decision: 'approved' }],
    });

    expect(screen.getByText('1 条中危：其他，材料 2，95%。已驳回的 1 条不算在内。')).toBeInTheDocument();
    const header = screen.getByRole('heading', { level: 1 }).closest('header')!;
    expect(header).toHaveTextContent('1条风险结论1条已驳回');
    expect(header).not.toHaveTextContent('高危');
    expect(screen.getByText('2 条，其中驳回 1 条，随报告一起导出')).toBeInTheDocument();
    const plan = screen.getByRole('region', { name: '对抗方案清单' });
    expect(plan).toHaveTextContent('其他 / 中危');
    expect(plan).not.toHaveTextContent('诈骗引流');
    expect(document.getElementById('section-001')).toHaveTextContent('材料 1诈骗引流高危 80%已驳回');
    expect(document.getElementById('section-002')).toHaveTextContent('材料 2其他中危 95%已通过');
  });

  it('says when a rule template wrote the report', () => {
    setStore({ ...SAMPLE, report: { ...SAMPLE.report!, sections: [{ heading: '风险摘要', body: '共发现 5 个实体、2 个风险点。', evidenceIds: ['ev-1'] }] } });
    renderPage('rpt-1');
    expect(screen.getByText('这份报告由规则写成，没有用大模型。')).toBeInTheDocument();
  });

  it('leads back to the case it was opened from, and offers the map only when the dashboard shows the same report', () => {
    const { unmount } = renderPageWithRouteState('rpt-1', { analysisSnapshot: SAMPLE, caseId: 'case-7' });
    expect(screen.getByRole('link', { name: /案件复核/ })).toHaveAttribute('href', '/review/case-7');
    expect(screen.queryByText('在图谱中查看')).toBeNull();
    unmount();

    setStore({ ...SAMPLE, report: { ...SAMPLE.report!, id: 'rpt-other' } });
    renderPageWithRouteState('rpt-1', { analysisSnapshot: SAMPLE, caseId: 'case-7' }).unmount();
    renderPage('rpt-other');
    expect(screen.getAllByText('在图谱中查看').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: /分析看板/ })).toHaveAttribute('href', '/dashboard');
  });

  it('shows the six most urgent disposal items first and the rest on request', () => {
    const ids = Array.from({ length: 9 }, (_, i) => i + 1);
    setStore({
      ...SAMPLE,
      entities: ids.map((n) => ({ id: `a-${n}`, type: 'account', valueMasked: `wx_****${n}`, confidence: 1 - n / 100, evidenceIds: ['ev-1'] })),
      riskFindings: [SAMPLE.riskFindings[1]],
    });
    renderPage('rpt-1');
    const plan = within(screen.getByRole('region', { name: '对抗方案清单' }));
    const listed = () => plan.getAllByRole('listitem').length;

    expect(listed()).toBe(6);
    expect(plan.getByText(/按风险和置信度列出前 6 项，共 10 项/)).toBeInTheDocument();
    fireEvent.click(plan.getByRole('button', { name: '显示全部 10 项' }));
    expect(listed()).toBe(10);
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

  it('shows an evidence-bound disposal plan whose references open the original sentence', () => {
    setStore({
      cleanIntels: [
        { id: 'intel-1', rawIntelId: 'raw-1', cleanTextMasked: '先加 wx_****case 进群，再点 https://****。', redactionStatus: 'redacted', piiFlags: [] },
      ],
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
    const plan = within(screen.getByRole('region', { name: '对抗方案清单' }));
    expect(plan.getByText('优先复核高危引流链路')).toBeInTheDocument();
    expect(plan.getByText('核查并处置关联账号')).toBeInTheDocument();
    expect(plan.getByText('隔离并监控引流入口')).toBeInTheDocument();

    const strip = screen.getByRole('region', { name: '原文' });
    const row = screen.getByText('链接：https://****').closest('tr')!;
    const ref = within(row).getByRole('button', { name: '材料 1' });
    expect(ref).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(ref);

    expect(ref).toHaveAttribute('aria-pressed', 'true');
    expect(strip).toHaveTextContent('先加 wx_****case 进群，再点 https://****。');
    expect(within(strip).getByText('https://****', { selector: 'mark' })).toBeInTheDocument();
    expect(within(strip).queryByText('wx_****case', { selector: 'mark' })).toBeNull();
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

  it('marks a critical issue as severe and as not passed', () => {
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
    const issue = screen.getByText('缺少证据支撑').closest('li')!;
    expect(within(issue).getByText('严重')).toBeInTheDocument();
    expect(within(issue).getByText('无证据论断')).toBeInTheDocument();
    expect(issue.querySelector('.wb-qc')).not.toBeNull();
    expect(screen.getByText('严重质检问题').nextElementSibling).toHaveTextContent('1 条');
  });

  it('marks a warning issue as a warning and as not passed', () => {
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
    const issue = screen.getByText('推断超出范围').closest('li')!;
    expect(within(issue).getByText('警告')).toBeInTheDocument();
    expect(issue.querySelector('.wb-qc')).not.toBeNull();
    expect(screen.queryByText('严重质检问题')).toBeNull();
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

  it('lists the entity behind each excerpt and the relations inside an expanded section', () => {
    const evidence = (id: string, quoteMasked: string) => ({ id, quoteMasked, evidenceType: 'source_quote', sourceIntelId: 'intel-1', createdAt: '2025-01-01T00:00:00Z' });
    setStore({
      cleanIntels: [{ id: 'intel-1', rawIntelId: 'raw-1', cleanTextMasked: '先加 wx_****abc 领群内步骤', redactionStatus: 'redacted', piiFlags: [] }],
      entities: [
        { id: 'a', type: 'account', valueMasked: 'wx_****abc', confidence: 0.9, evidenceIds: ['ev-1'] },
        { id: 'g', type: 'group', valueMasked: '群内', confidence: 0.8, evidenceIds: ['ev-2'] },
        { id: 'other', type: 'tool', valueMasked: '别处的工具', confidence: 0.8, evidenceIds: ['ev-3'] },
      ],
      relations: [
        { id: 'r-1', sourceEntityId: 'a', targetEntityId: 'g', relationType: 'lures_to', confidence: 0.78, evidenceIds: ['ev-1'] },
        { id: 'r-2', sourceEntityId: 'a', targetEntityId: 'other', relationType: 'uses_tool', confidence: 0.5, evidenceIds: ['ev-3'] },
      ],
      riskFindings: [],
      evidenceItems: [evidence('ev-1', '先加 wx_****abc'), evidence('ev-2', '领群内步骤'), evidence('ev-3', '别处的工具')],
      agentSteps: [],
      report: {
        id: 'report-001',
        title: '测试报告',
        sections: [{ heading: '风险摘要', body: '测试内容', evidenceIds: ['ev-1', 'ev-2'] }],
        evidenceIds: [],
        qualityIssues: [],
        createdAt: '2025-01-01T00:00:00Z',
      },
    });
    renderPage('001');
    fireEvent.click(screen.getByRole('button', { name: '展开证据详情' }));

    const chapter = within(document.getElementById('section-001')!);
    const row = chapter.getByText('wx_****abc', { selector: 'mark' }).closest('tr')!;
    expect(row).toHaveTextContent('先加 wx_****abc…');
    expect(row).toHaveTextContent('账号：wx_****abc');
    expect(row).toHaveTextContent('原文摘录');
    expect(row).toHaveTextContent('材料 1');

    const relations = chapter.getByText('实体关系').nextElementSibling!;
    expect(relations.children).toHaveLength(1);
    expect(relations).toHaveTextContent('wx_****abc 账号 引流至 群内 群组78%');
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

  it('displays createdAt in the same format as every other page when report has createdAt', () => {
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
    expect(screen.getByText(/^2025-06-15 \d{2}:\d{2}$/)).toBeInTheDocument();
  });

  it('shows an info issue as a hint, not as a failed check', () => {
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
    const issue = screen.getByText('脱敏检查通过').closest('li')!;
    expect(within(issue).getByText('提示')).toBeInTheDocument();
    expect(issue.querySelector('.wb-qc')).toBeNull();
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
    const chapter = within(document.getElementById('section-001')!);
    expect(chapter.getAllByText('敏感泄漏')).toHaveLength(1);
    expect(chapter.getByText('含未脱敏手机号', { exact: false })).toBeInTheDocument();

    // 质检列表里的「看章节 01」跳到同一章
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    fireEvent.click(screen.getByRole('button', { name: '看章节 01' }));
    expect(scrollIntoView.mock.contexts[0]).toBe(document.getElementById('section-001'));
    expect(screen.getByLabelText('报告章节标题：章节 01 · 风险分析')).toHaveFocus();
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
    // and the entity's original text is already open
    expect(screen.getByRole('region', { name: '原文' })).toHaveTextContent(/证据1.*证据2.*user\*\*\*/s);
  });

  it('goes to the chapter of the message, not to the overview that cites everything', () => {
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;
    const sections = [
      { heading: '风险摘要', body: '总述。', evidenceIds: ['ev-1', 'ev-2', 'ev-3'] },
      ...[1, 2, 3].map((n) => ({ heading: `情报 ri-${n} 明细`, body: `第 ${n} 条。`, evidenceIds: [`ev-${n}`] })),
    ];
    setStore({ ...SAMPLE, report: { ...SAMPLE.report!, sections } });
    renderPageWithHash('rpt-1', '#entity-e-4');

    expect(scrollIntoViewMock.mock.contexts[0]).toBe(document.getElementById('section-003'));
  });

  it('scrolls to the section named by #section-XXX', () => {
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;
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
    });

    renderPageWithHash('report-001', '#section-002');

    expect(scrollIntoViewMock.mock.contexts[0]).toBe(document.getElementById('section-002'));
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
    expect(within(document.getElementById('section-001')!).getByText(/本章节存在无证据支撑的论断/)).toBeInTheDocument();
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
    expect(screen.queryByText(/本章节存在无证据支撑的论断/)).toBeNull();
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

    expect(screen.getByRole('button', { name: '导出 Markdown' })).toBeInTheDocument();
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

    fireEvent.click(screen.getByRole('button', { name: '导出 Markdown' }));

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

    expect(screen.getByRole('button', { name: /导出 PDF/ })).toBeInTheDocument();
  });

  it('does not render export buttons when no report', () => {
    renderPage('001');

    expect(screen.queryByRole('button', { name: '导出 Markdown' })).toBeNull();
    expect(screen.queryByRole('button', { name: /导出 PDF/ })).toBeNull();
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

    expect(screen.queryByRole('button', { name: '导出 Markdown' })).toBeNull();
    expect(screen.queryByRole('button', { name: /导出 PDF/ })).toBeNull();
  });

  it('answers a Markdown export on the button and in the live region, without a toast', () => {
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

    const button = screen.getByRole('button', { name: '导出 Markdown' });
    expect(button.querySelector('.wb-tick')).toBeNull();
    fireEvent.click(button);

    expect(mockMessageSuccess).not.toHaveBeenCalled();
    expect(screen.getByText('Markdown 报告已导出').closest('[aria-live]')).toHaveClass('visually-hidden');
    expect(button.querySelectorAll('.wb-tick')).toHaveLength(1);
  });

  it('draws one tick however often Markdown is exported, and takes it away again', () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:report'), revokeObjectURL: vi.fn() });
      setStore({
        cleanIntels: [], entities: [], relations: [], riskFindings: [], evidenceItems: [], agentSteps: [], qualityIssues: [],
        report: { id: 'report-001', title: '测试报告', sections: [], evidenceIds: [], qualityIssues: [], createdAt: '2025-01-01T00:00:00Z' },
      });
      renderPage('001');
      const button = screen.getByRole('button', { name: '导出 Markdown' });
      fireEvent.click(button);
      act(() => vi.advanceTimersByTime(1000));
      fireEvent.click(button);
      act(() => vi.advanceTimersByTime(1000));
      expect(button.querySelectorAll('.wb-tick')).toHaveLength(1);
      act(() => vi.advanceTimersByTime(1000));
      expect(button.querySelector('.wb-tick')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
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

    fireEvent.click(screen.getByRole('button', { name: /导出 PDF/ }));

    expect(mockMessageSuccess).toHaveBeenCalledWith('正在打开打印窗口，请选择"另存为 PDF"完成导出');
  });
});
