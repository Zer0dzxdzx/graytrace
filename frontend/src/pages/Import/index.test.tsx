import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import ImportPage from './index';
import * as analyzeApi from '../../api/analyze';
import type { AnalysisRunResult } from '../../api/analyze';
import * as ocrApi from '../../api/ocr';
import type { OcrImagePayloadResult } from '../../api/ocr';
import { useAnalysisStore } from '../../store/analysisStore';

vi.mock('../../api/analyze');
vi.mock('../../api/ocr');

const mockRunAnalysis = vi.mocked(analyzeApi.runAnalysis);
const mockUploadOcrImage = vi.mocked(ocrApi.uploadOcrImage);

const mockResult: AnalysisRunResult = {
  cleanIntels: [
    {
      id: 'ci-1',
      rawIntelId: 'ri-1',
      cleanTextMasked: '加微信 138****1234 看纯C源',
      redactionStatus: 'redacted' as const,
      piiFlags: ['phone'],
    },
    {
      id: 'ci-2',
      rawIntelId: 'ri-2',
      cleanTextMasked: '正常内容 无敏感信息',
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
  ],
  relations: [],
  riskFindings: [
    {
      id: 'rf-1',
      riskType: 'fraud_traffic' as const,
      riskLevel: 'high' as const,
      confidence: 0.9,
      evidenceIds: ['ev-1'],
    },
  ],
  evidenceItems: [],
  agentSteps: [
    {
      id: 'as-1',
      agentName: 'compliance_clean' as const,
      status: 'success' as const,
      inputSummary: 'input',
      outputSummary: 'cleaned output',
      durationMs: 100,
      createdAt: '2024-01-01T00:00:00Z',
    },
  ],
};

const validJson = JSON.stringify([
  { content: 'test', sourceType: 'simulated', createdAt: '2024-01-01T00:00:00Z' },
]);

const mockOcrResult: OcrImagePayloadResult = {
  fileName: 'shot.png',
  contentLength: 2048,
  ocrMode: 'chi_sim+eng-psm6',
  warnings: [],
  payload: [
    {
      content: '截图文字：联系 **** 进群看老师带',
      sourceType: 'desensitized',
      createdAt: '2026-06-09T00:00:00Z',
    },
  ],
};

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="current-path">{location.pathname}</span>;
}

function renderPage() {
  return render(
    <MemoryRouter>
      <ImportPage />
      <LocationProbe />
    </MemoryRouter>,
  );
}

function fillAndSubmit() {
  const textarea = screen.getByPlaceholderText(/粘贴情报文本/);
  fireEvent.change(textarea, { target: { value: validJson } });
  fireEvent.click(screen.getByRole('button', { name: '开始分析' }));
}

function getOcrFileInput() {
  const input = document.querySelector('input[type="file"][accept*=".png"]');
  expect(input).not.toBeNull();
  return input as HTMLInputElement;
}

describe('ImportPage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    useAnalysisStore.setState({ lastResult: null, lastInput: null });
  });

  it('renders Upload area, TextArea and submit button on initial load', () => {
    renderPage();
    const textarea = screen.getByPlaceholderText(/粘贴情报文本/) as HTMLTextAreaElement;

    expect(screen.getByText('原始情报输入')).toBeInTheDocument();
    expect(screen.getByText(/输入情报/)).toBeInTheDocument();
    expect(screen.getAllByText(/Agent 清洗/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/证据绑定/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/风险研判/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('粘贴一条情报')).toBeInTheDocument();
    expect(screen.getByText('导入 JSON 文件')).toBeInTheDocument();
    expect(screen.queryByText('提交后会发生什么')).not.toBeInTheDocument();
    const inputSection = screen.getByText('粘贴一条情报').closest('.import-task-grid');
    const submitSection = screen.getByLabelText('情报导入操作');
    expect(inputSection).not.toBeNull();
    expect(inputSection!.compareDocumentPosition(submitSection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText(/聊天记录、群公告或线索描述/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '开始分析' })).toBeInTheDocument();
    expect(screen.getByText('载入示例并进入分析流程')).toBeInTheDocument();
    expect(screen.getByText('下一步')).toBeInTheDocument();
    expect(screen.getByText('提交成功后进入 Agent 清洗，完成脱敏与实体抽取。')).toBeInTheDocument();
    expect(textarea).toBeInTheDocument();
    expect(textarea.placeholder).toContain('wx_****abc');
    expect(textarea.placeholder).not.toMatch(/\d{11}/);
    expect(screen.getByText('点击上传 JSON 文件')).toBeInTheDocument();
    expect(screen.getByText('点击选择 JSON 文件，或把 JSON 文件拖拽到此处上传。')).toBeInTheDocument();
    expect(screen.getByText('点击选择文件')).toBeInTheDocument();
    expect(screen.getByText('拖拽到此处')).toBeInTheDocument();
  });

  it('shows image OCR upload with advanced CLI usage collapsed by default', () => {
    renderPage();

    expect(screen.getByText('上传截图 OCR')).toBeInTheDocument();
    expect(screen.getByText('点击上传截图')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '识别说明' })).toBeInTheDocument();
    expect(screen.queryByText('适合文字清晰、包含转账、联系方式、机器人指令或群公告的聊天截图。')).not.toBeInTheDocument();
    expect(screen.queryByText('低清、遮挡、多列界面，或 AI 账号售卖、邮箱账密、sk 等截图可能漏识别。')).not.toBeInTheDocument();
    expect(screen.queryByText('识别结果只是预填线索，请先核对关键对象、动作和金额。')).not.toBeInTheDocument();
    expect(screen.queryByText('uv run python scripts/ocr_image_payload.py path/to/image.png')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '识别说明' }));

    expect(screen.getByText('适合文字清晰、包含转账、联系方式、机器人指令或群公告的聊天截图。')).toBeInTheDocument();
    expect(screen.getByText('低清、遮挡、多列界面，或 AI 账号售卖、邮箱账密、sk 等截图可能漏识别。')).toBeInTheDocument();
    expect(screen.getByText('识别结果只是预填线索，请先核对关键对象、动作和金额。')).toBeInTheDocument();
    expect(screen.getByText('不抓取远程图片 URL')).toBeInTheDocument();
    expect(screen.getByText('不保存原始图片')).toBeInTheDocument();
    expect(screen.getByText('本地图片 / 截图 → OCR → 脱敏 → /api/analyze/run payload')).toBeInTheDocument();
    expect(screen.getByText('本地命令').parentElement?.parentElement).toHaveStyle({
      gridTemplateColumns: '1fr',
    });
    expect(screen.getByText('uv run python scripts/ocr_image_payload.py path/to/image.png')).toBeInTheDocument();
    expect(screen.getByText('需本机安装 tesseract CLI')).toBeInTheDocument();
  });

  it('uploads an image, previews masked OCR text, and starts analysis from the OCR payload', async () => {
    mockUploadOcrImage.mockResolvedValueOnce(mockOcrResult);
    mockRunAnalysis.mockResolvedValueOnce(mockResult);
    renderPage();

    const file = new File(['image-bytes'], 'shot.png', { type: 'image/png' });
    fireEvent.change(getOcrFileInput(), { target: { files: [file] } });

    await waitFor(() => {
      expect(mockUploadOcrImage).toHaveBeenCalledWith(file);
      expect(screen.getByText('OCR 识别结果')).toBeInTheDocument();
      expect(screen.getByText('shot.png · 2 KB')).toBeInTheDocument();
      expect(screen.getByText('脱敏预览')).toBeInTheDocument();
      expect(screen.getByText('请先核对识别结果')).toBeInTheDocument();
      expect(screen.getByText('OCR 可能漏行或误读，确认关键信息完整后再进入分析。')).toBeInTheDocument();
      expect(screen.getByText('截图文字：联系 **** 进群看老师带')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: '用识别结果开始分析' }));

    await waitFor(() => {
      expect(mockRunAnalysis).toHaveBeenCalledWith(mockOcrResult.payload);
      expect(screen.getByTestId('current-path')).toHaveTextContent('/clean');
    });
  });

  it('shows OCR fallback warnings before analysis', async () => {
    mockUploadOcrImage.mockResolvedValueOnce({
      ...mockOcrResult,
      ocrMode: 'default',
      warnings: ['中文 OCR 语言包不可用，已降级为默认 tesseract 识别，中文截图准确率可能下降。'],
    });
    renderPage();

    const file = new File(['image-bytes'], 'shot.png', { type: 'image/png' });
    fireEvent.change(getOcrFileInput(), { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText('OCR 环境提示')).toBeInTheDocument();
      expect(screen.getByText('中文 OCR 语言包不可用，已降级为默认 tesseract 识别，中文截图准确率可能下降。')).toBeInTheDocument();
      expect(screen.getByText('default')).toBeInTheDocument();
    });
  });

  it('keeps user on import page and shows error when OCR upload fails', async () => {
    mockUploadOcrImage.mockRejectedValueOnce(new Error('图片文件不能超过 5MB'));
    renderPage();

    const file = new File(['image-bytes'], 'large.png', { type: 'image/png' });
    fireEvent.change(getOcrFileInput(), { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText('图片文件不能超过 5MB')).toBeInTheDocument();
    });
    expect(mockRunAnalysis).not.toHaveBeenCalled();
    expect(screen.getByTestId('current-path')).toHaveTextContent('/');
  });

  it('rejects oversized OCR image before upload', async () => {
    renderPage();

    const file = new File(['x'.repeat(5 * 1024 * 1024 + 1)], 'large.png', { type: 'image/png' });
    fireEvent.change(getOcrFileInput(), { target: { files: [file] } });

    expect(mockUploadOcrImage).not.toHaveBeenCalled();
    expect(await screen.findByText('图片文件不能超过 5MB')).toBeInTheDocument();
  });

  it('rejects unsupported OCR file types before upload', async () => {
    renderPage();

    const file = new File(['plain text'], 'note.txt', { type: 'text/plain' });
    fireEvent.change(getOcrFileInput(), { target: { files: [file] } });

    expect(mockUploadOcrImage).not.toHaveBeenCalled();
    expect(await screen.findByText('请上传 PNG、JPG、WEBP、BMP 或 TIFF 图片')).toBeInTheDocument();
  });

  it('fills demo intel and starts analysis', async () => {
    mockRunAnalysis.mockResolvedValueOnce(mockResult);
    renderPage();

    fireEvent.click(screen.getByText('载入示例并进入分析流程'));

    const textarea = screen.getByPlaceholderText(/粘贴情报文本/) as HTMLTextAreaElement;
    expect(textarea.value).toContain('simulated');
    expect(textarea.value).toContain('wx_****abc');
    expect(textarea.value).toContain('内部学习群');

    await waitFor(() => {
      expect(mockRunAnalysis).toHaveBeenCalled();
      expect(screen.getByTestId('current-path')).toHaveTextContent('/clean');
    });
  });

  it('calls runAnalysis on submit with parsed TextArea content', async () => {
    mockRunAnalysis.mockResolvedValueOnce(mockResult);
    renderPage();
    fillAndSubmit();

    await waitFor(() => {
      expect(mockRunAnalysis).toHaveBeenCalledWith([
        { content: 'test', sourceType: 'simulated', createdAt: '2024-01-01T00:00:00Z' },
      ]);
    });
  });

  it('submits uploaded JSON when no text has replaced it', async () => {
    mockRunAnalysis.mockResolvedValueOnce(mockResult);
    renderPage();

    const file = new File([validJson], 'intel.json', { type: 'application/json' });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText('已加载: intel.json')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: '开始分析' }));

    await waitFor(() => {
      expect(mockRunAnalysis).toHaveBeenCalledWith([
        { content: 'test', sourceType: 'simulated', createdAt: '2024-01-01T00:00:00Z' },
      ]);
    });
  });

  it('shows a parsed batch summary for uploaded JSON and submits sanitized items', async () => {
    mockRunAnalysis.mockResolvedValueOnce(mockResult);
    renderPage();

    const batchJson = JSON.stringify([
      {
        id: 'intel-001',
        content: '第一条线索',
        sourceType: 'public_sample',
        createdAt: '2026-06-09T10:00:00Z',
        _goldenLabels: { riskType: 'fraud_traffic' },
      },
      {
        id: 'intel-002',
        content: '第二条线索',
        sourceType: 'simulated',
        createdAt: '2026-06-09T10:01:00Z',
        _goldenLabels: { riskType: 'tool_trade' },
      },
      {
        id: 'intel-003',
        content: '第三条线索',
        sourceType: 'desensitized',
        createdAt: '2026-06-09T10:02:00Z',
        _goldenLabels: { riskType: 'job_scam' },
      },
    ]);
    const file = new File([batchJson], 'v0.json', { type: 'application/json' });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText('已加载: v0.json')).toBeInTheDocument();
      expect(screen.getByText('3 条情报')).toBeInTheDocument();
      expect(screen.getByText('已裁剪为 content / sourceType / createdAt')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: '开始分析' }));

    await waitFor(() => {
      const [arg] = mockRunAnalysis.mock.calls[0] as unknown as [Array<Record<string, unknown>>];
      expect(arg).toEqual([
        {
          content: '第一条线索',
          sourceType: 'public_sample',
          createdAt: '2026-06-09T10:00:00Z',
        },
        {
          content: '第二条线索',
          sourceType: 'simulated',
          createdAt: '2026-06-09T10:01:00Z',
        },
        {
          content: '第三条线索',
          sourceType: 'desensitized',
          createdAt: '2026-06-09T10:02:00Z',
        },
      ]);
      expect(arg[0]).not.toHaveProperty('id');
      expect(arg[0]).not.toHaveProperty('_goldenLabels');
    });
  });

  it('uses pasted text after an uploaded file is replaced by typing', async () => {
    mockRunAnalysis.mockResolvedValueOnce(mockResult);
    renderPage();

    const file = new File([validJson], 'intel.json', { type: 'application/json' });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText('已加载: intel.json')).toBeInTheDocument();
    });

    const textarea = screen.getByPlaceholderText(/粘贴情报文本/);
    fireEvent.change(textarea, { target: { value: '手动输入的新线索' } });

    expect(screen.queryByText('已加载: intel.json')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '开始分析' }));

    await waitFor(() => {
      const [arg] = mockRunAnalysis.mock.calls[0] as [Array<{ content: string; sourceType: string; createdAt: string }>];
      expect(arg[0].content).toBe('手动输入的新线索');
      expect(arg[0].sourceType).toBe('simulated');
    });
  });

  it('strips extra fields from JSON items, keeping only content/sourceType/createdAt', async () => {
    mockRunAnalysis.mockResolvedValueOnce(mockResult);
    renderPage();

    const extraJson = JSON.stringify([
      { content: 'intel text', sourceType: 'simulated', createdAt: '2024-01-01T00:00:00Z', id: 'should-be-dropped', _goldenLabels: { riskType: 'fraud_traffic' } },
    ]);
    const textarea = screen.getByPlaceholderText(/粘贴情报文本/);
    fireEvent.change(textarea, { target: { value: extraJson } });
    fireEvent.click(screen.getByRole('button', { name: '开始分析' }));

    await waitFor(() => {
      const [arg] = mockRunAnalysis.mock.calls[0] as unknown as [Array<Record<string, unknown>>];
      expect(arg[0]).toEqual({
        content: 'intel text',
        sourceType: 'simulated',
        createdAt: '2024-01-01T00:00:00Z',
      });
      expect(arg[0]).not.toHaveProperty('id');
      expect(arg[0]).not.toHaveProperty('_goldenLabels');
    });
  });

  it('navigates to clean after successful analysis', async () => {
    mockRunAnalysis.mockResolvedValueOnce(mockResult);
    renderPage();
    fillAndSubmit();

    await waitFor(() => {
      expect(screen.getByTestId('current-path')).toHaveTextContent('/clean');
    });
  });

  it('does not render import-page success summary after success', async () => {
    mockRunAnalysis.mockResolvedValueOnce(mockResult);
    renderPage();
    fillAndSubmit();

    await waitFor(() => {
      expect(screen.getByTestId('current-path')).toHaveTextContent('/clean');
    });

    expect(screen.queryByText('本次研判摘要')).not.toBeInTheDocument();
    expect(screen.queryByText('下一步建议')).not.toBeInTheDocument();
    expect(screen.queryByText('实体列表')).not.toBeInTheDocument();
    expect(screen.queryByText('Agent 执行时间线')).not.toBeInTheDocument();
    expect(screen.queryByText('加微信 138****1234 看纯C源')).not.toBeInTheDocument();
  });

  it('writes result to analysis store on success', async () => {
    mockRunAnalysis.mockResolvedValueOnce(mockResult);
    renderPage();
    fillAndSubmit();

    await waitFor(() => {
      const state = useAnalysisStore.getState();
      expect(state.lastResult).not.toBeNull();
      expect(state.lastInput).not.toBeNull();
    });
  });

  it('shows Alert error message on API failure', async () => {
    mockRunAnalysis.mockRejectedValueOnce(new Error('分析请求失败，请稍后重试'));
    renderPage();
    fillAndSubmit();

    await waitFor(() => {
      expect(screen.getByText('分析请求失败，请稍后重试')).toBeInTheDocument();
    });
  });

  it('auto-wraps plain text as simulated intel on submit', async () => {
    mockRunAnalysis.mockResolvedValueOnce(mockResult);
    renderPage();

    const textarea = screen.getByPlaceholderText(/粘贴情报文本/);
    fireEvent.change(textarea, { target: { value: '加微信 phone_****_demo 看老师带' } });
    fireEvent.click(screen.getByRole('button', { name: '开始分析' }));

    await waitFor(() => {
      const [arg] = mockRunAnalysis.mock.calls[0] as [Array<{ content: string; sourceType: string; createdAt: string }>];
      expect(arg[0].content).toBe('加微信 phone_****_demo 看老师带');
      expect(arg[0].sourceType).toBe('simulated');
      expect(arg[0].createdAt).toBeTruthy();
    });
  });

  it('disables submit button during loading', async () => {
    let resolve: (value: typeof mockResult) => void;
    const promise = new Promise<typeof mockResult>((r) => {
      resolve = r;
    });
    mockRunAnalysis.mockReturnValueOnce(promise);
    renderPage();
    fillAndSubmit();

    await waitFor(() => {
      const button = screen.getByRole('button', { name: /开始分析/ });
      expect(button).toBeDisabled();
    });

    await act(async () => {
      resolve!(mockResult);
      await promise;
    });
  });

  it('renders skeleton-style agent progress while loading', async () => {
    let resolve: (value: typeof mockResult) => void;
    const promise = new Promise<typeof mockResult>((r) => {
      resolve = r;
    });
    mockRunAnalysis.mockReturnValueOnce(promise);
    renderPage();
    fillAndSubmit();

    await waitFor(() => {
      expect(screen.getByText('分析链路预热中')).toBeInTheDocument();
      expect(screen.getByText(/仅展示预计链路顺序/)).toBeInTheDocument();
      expect(screen.getByText('请求中')).toBeInTheDocument();
      expect(screen.getAllByText('合规清洗').length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText('报告质检').length).toBeGreaterThanOrEqual(1);
      expect(document.querySelector('.ant-tag-processing')).toBeNull();
    });

    await act(async () => {
      resolve!(mockResult);
      await promise;
    });
  });
});
