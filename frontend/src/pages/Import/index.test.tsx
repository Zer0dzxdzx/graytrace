import { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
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

    expect(screen.getByRole('heading', { level: 1, name: '情报导入' })).toBeInTheDocument();
    // 四步按顺序列出
    expect(screen.getAllByText(/^(合规清洗|分类抽取|关系绑定|研判质检)$/).map((el) => el.textContent))
      .toEqual(['合规清洗', '分类抽取', '关系绑定', '研判质检']);
    expect(screen.getByRole('heading', { name: '粘贴一条情报' })).toBeInTheDocument();
    expect(screen.getByLabelText(/导入 JSON 文件/)).toHaveAttribute('accept', '.json');
    expect(screen.queryByText('提交后会发生什么')).not.toBeInTheDocument();
    const submitSection = screen.getByRole('group', { name: '情报导入操作' });
    expect(textarea.compareDocumentPosition(submitSection) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText(/聊天记录、群公告或线索描述/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '开始分析' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '跑一遍样例' })).toBeInTheDocument();
    expect(screen.getByText('提交成功后进入合规清洗，完成脱敏与实体抽取。')).toBeInTheDocument();
    expect(textarea).toBeInTheDocument();
    expect(textarea.placeholder).toContain('wx_****abc');
    expect(textarea.placeholder).not.toMatch(/\d{11}/);
    expect(screen.getAllByText(/或拖到这里/)).toHaveLength(2);
    // 没有结果时没有「下一步」可去
    expect(screen.queryByRole('link', { name: /下一步/ })).not.toBeInTheDocument();
  });

  it('previews the built-in sample before anything is entered', () => {
    renderPage();

    const preview = screen.getByRole('region', { name: '内置样例，6 条' });
    expect(within(preview).getAllByRole('listitem')).toHaveLength(6);
    expect(within(preview).getByText(/先加 wx_\*\*\*\*teach31 领群内步骤/)).toBeInTheDocument();
    expect(mockRunAnalysis).not.toHaveBeenCalled();
  });

  it('asks for content instead of calling the API when nothing is entered', () => {
    renderPage();
    const start = screen.getByRole('button', { name: '开始分析' });
    expect(start).toHaveAttribute('aria-disabled', 'true');
    expect(start).toHaveAccessibleDescription('先粘贴文字或上传文件，才能开始分析。');
    fireEvent.click(start);

    expect(screen.getByRole('alert')).toHaveTextContent('还没有内容');
    expect(screen.getByPlaceholderText(/粘贴情报文本/)).toHaveFocus();
    expect(mockRunAnalysis).not.toHaveBeenCalled();
  });

  it('numbers the last batch like the other pages, after duplicates were taken out', () => {
    const texts = ['加微信 13812341234 看纯C源', '加微信 13812341234 看纯C源', '正常内容 无敏感信息'];
    useAnalysisStore.setState({
      lastResult: { ...mockResult, cleanIntels: mockResult.cleanIntels.slice(0, 2) },
      lastInput: texts.map((content) => ({ content, sourceType: 'simulated', createdAt: '2024-01-01T00:00:00Z' })),
    });
    renderPage();

    const list = screen.getByRole('region', { name: '上次分析的 3 条情报' });
    expect(within(list).getAllByRole('listitem').map((item) => item.querySelector('b')!.textContent)).toEqual(['材料 1', '已去除', '材料 2']);
  });

  it('shows the last analyzed batch and the way on after coming back', () => {
    useAnalysisStore.setState({
      lastResult: mockResult,
      lastInput: [{ content: '上一批的线索', sourceType: 'simulated', createdAt: '2024-01-01T00:00:00Z' }],
    });
    renderPage();

    expect(screen.getByRole('region', { name: '上次分析的 1 条情报' })).toHaveTextContent('上一批的线索');
    expect(screen.getByRole('link', { name: /下一步：合规清洗/ })).toHaveAttribute('href', '/clean');

    // 放进新的一批以后，「下一步」指向的还是旧结果，所以收起来
    fireEvent.change(screen.getByPlaceholderText(/粘贴情报文本/), { target: { value: '新的线索' } });
    expect(screen.getByRole('region', { name: '1 条情报' })).toHaveTextContent('新的线索');
    expect(screen.queryByRole('link', { name: /下一步/ })).not.toBeInTheDocument();
  });

  it('names the items the backend would reject and blocks the submit', () => {
    renderPage();
    const mixed = [
      { content: '正常的一条' },
      { text: '字段名写错' },
      { content: '来源不认识', sourceType: 'telegram' },
      { content: '时间不对', createdAt: '昨天' },
    ];
    fireEvent.change(screen.getByPlaceholderText(/粘贴情报文本/), { target: { value: JSON.stringify(mixed) } });

    const summary = screen.getByText('3 条不能分析，改好再开始').closest('div')!;
    expect(summary).toHaveTextContent('第 2 条：没有 content');
    expect(summary).toHaveTextContent('第 3 条：sourceType 是「telegram」');
    expect(summary).toHaveTextContent('第 4 条：createdAt 是「昨天」');
    expect(screen.getByRole('button', { name: '开始分析' })).toBeDisabled();
  });

  it('lists a big batch in part until asked, but never folds away a bad item', () => {
    renderPage();
    const batch = Array.from({ length: 60 }, (_, i) => ({ content: `线索 ${i + 1}` }));
    const textarea = screen.getByPlaceholderText(/粘贴情报文本/);
    fireEvent.change(textarea, { target: { value: JSON.stringify(batch) } });

    const list = screen.getByRole('region', { name: '60 条情报' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(8);
    fireEvent.click(screen.getByRole('button', { name: '显示全部 60 条' }));
    expect(within(list).getAllByRole('listitem')).toHaveLength(60);
    fireEvent.click(screen.getByRole('button', { name: '只看前 8 条' }));
    expect(within(list).getAllByRole('listitem')).toHaveLength(8);

    batch[59].content = '';
    fireEvent.change(textarea, { target: { value: JSON.stringify(batch) } });
    expect(within(screen.getByRole('region', { name: '60 条情报' })).getByText(/^不能分析：/)).toBeInTheDocument();
  });

  it('warns that broken JSON will be analyzed as one piece of text', async () => {
    mockRunAnalysis.mockResolvedValueOnce(mockResult);
    renderPage();
    const broken = '[{"content": "少了引号, "sourceType": "simulated"}]';
    fireEvent.change(screen.getByPlaceholderText(/粘贴情报文本/), { target: { value: broken } });

    expect(screen.getByText('看起来是 JSON，但格式有误')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '开始分析' }));
    await waitFor(() => expect(mockRunAnalysis.mock.calls[0][0]).toMatchObject([{ content: broken }]));
  });

  it('clears the current batch and goes back to the sample', async () => {
    renderPage();
    const file = new File([validJson], 'intel.json', { type: 'application/json' });
    fireEvent.change(screen.getByLabelText(/导入 JSON 文件/), { target: { files: [file] } });
    fireEvent.click(await screen.findByRole('button', { name: '清空' }));

    expect(screen.queryByText('已加载: intel.json')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: '内置样例，6 条' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/粘贴情报文本/)).toHaveFocus();
  });

  it('rejects files that are not JSON or hold no intel', async () => {
    renderPage();
    const input = screen.getByLabelText(/导入 JSON 文件/);

    fireEvent.change(input, { target: { files: [new File(['x'], 'note.txt', { type: 'text/plain' })] } });
    expect(await screen.findByText('请选择 .json 文件')).toBeInTheDocument();
    fireEvent.change(input, { target: { files: [new File(['[]'], 'none.json', { type: 'application/json' })] } });
    expect(await screen.findByText('none.json 里没有情报')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '内置样例，6 条' })).toBeInTheDocument();
  });

  it('accepts a JSON file dropped on the upload area', async () => {
    renderPage();
    const file = new File([validJson], 'dropped.json', { type: 'application/json' });
    fireEvent.drop(screen.getByText('导入 JSON 文件').closest('label')!, { dataTransfer: { files: [file] } });

    expect(await screen.findByText('已加载: dropped.json')).toBeInTheDocument();
  });

  it('shows image OCR upload with advanced CLI usage collapsed by default', () => {
    renderPage();

    expect(screen.getByText('上传截图 OCR')).toBeInTheDocument();
    expect(getOcrFileInput()).toBeEnabled();
    expect(screen.getByRole('button', { name: '识别说明' })).toHaveAttribute('aria-expanded', 'false');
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
    expect(screen.getByText('本地命令')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '识别说明' })).toHaveAttribute('aria-expanded', 'true');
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
      expect(screen.getByText('shot.png，2 KB')).toBeInTheDocument();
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

    fireEvent.click(screen.getByRole('button', { name: '跑一遍样例' }));

    const textarea = screen.getByPlaceholderText(/粘贴情报文本/) as HTMLTextAreaElement;
    expect(textarea.value).toContain('simulated');
    expect(textarea.value).toContain('wx_****abc');
    expect(textarea.value).toContain('内部学习群');

    await waitFor(() => {
      expect(mockRunAnalysis).toHaveBeenCalled();
      expect(screen.getByTestId('current-path')).toHaveTextContent('/clean');
    });
  });

  function BackButton() {
    const navigate = useNavigate();
    return <button type="button" onClick={() => navigate(-1)}>后退</button>;
  }

  function renderDemo(result: Promise<AnalysisRunResult>) {
    mockRunAnalysis.mockReturnValueOnce(result);
    return render(
      <StrictMode>
        <MemoryRouter initialEntries={['/', '/import?demo=1']} initialIndex={1}>
          <Routes>
            <Route path="/import" element={<ImportPage />} />
            <Route path="*" element={null} />
          </Routes>
          <LocationProbe />
          <BackButton />
        </MemoryRouter>
      </StrictMode>,
    );
  }

  it('runs the built-in sample once from the home page and opens its report', async () => {
    renderDemo(Promise.resolve({ ...mockResult, report: { ...mockResult.report!, id: 'r-demo' } }));

    await waitFor(() => {
      expect(screen.getByTestId('current-path')).toHaveTextContent('/report/r-demo');
    }, { timeout: 3000 });
    expect(mockRunAnalysis).toHaveBeenCalledTimes(1);
    expect(mockRunAnalysis.mock.calls[0][0]).toHaveLength(6);

    // 后退到导入页时不能再跑一遍
    fireEvent.click(screen.getByText('后退'));
    expect(screen.getByTestId('current-path')).toHaveTextContent('/import');
    expect(mockRunAnalysis).toHaveBeenCalledTimes(1);
  });

  it('stays long enough to be read when the sample comes back at once, but shows a failure right away', async () => {
    const pause = () => act(async () => { await new Promise((resolve) => { setTimeout(resolve, 300); }); });
    const { unmount } = renderDemo(Promise.resolve({ ...mockResult, report: { ...mockResult.report!, id: 'r-demo' } }));
    await pause();
    expect(screen.getByTestId('current-path')).toHaveTextContent(/^\/import$/);
    expect(screen.getByText('请求中')).toBeInTheDocument();
    unmount();

    renderDemo(Promise.reject(new Error('断网了')));
    await pause();
    expect(screen.getByText('断网了')).toBeInTheDocument();
  });

  it('does not pull the visitor back after they leave while the sample is running', async () => {
    let finish: (value: AnalysisRunResult) => void = () => undefined;
    renderDemo(new Promise((resolve) => { finish = resolve; }));

    fireEvent.click(screen.getByText('后退'));
    expect(screen.getByTestId('current-path')).toHaveTextContent(/^\/$/);

    await act(async () => {
      finish(mockResult);
      await new Promise((resolve) => { setTimeout(resolve, 1000); });
    });
    expect(screen.getByTestId('current-path')).toHaveTextContent(/^\/$/);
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

  it('no longer counts the batch as waiting once it has been analyzed', async () => {
    mockRunAnalysis.mockResolvedValueOnce(mockResult);
    renderPage();
    fillAndSubmit();

    expect(await screen.findByRole('heading', { name: '上次分析的 1 条情报' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 }).closest('header')).toHaveTextContent('1条已分析');
    expect(screen.getByRole('textbox')).toHaveValue('');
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

    // 内容还在，点重试就用同一批再发一次
    mockRunAnalysis.mockResolvedValueOnce(mockResult);
    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    await waitFor(() => expect(screen.getByTestId('current-path')).toHaveTextContent('/clean'));
    expect(mockRunAnalysis.mock.calls[1]).toEqual(mockRunAnalysis.mock.calls[0]);
  });

  it('keeps the earlier result when a later analysis fails', async () => {
    useAnalysisStore.getState().setResult([], mockResult);
    mockRunAnalysis.mockRejectedValueOnce(new Error('分析请求失败（500）'));
    renderPage();
    fillAndSubmit();

    expect(await screen.findByText('分析请求失败（500）')).toBeInTheDocument();
    expect(useAnalysisStore.getState().lastResult).toEqual(mockResult);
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
      const button = screen.getByRole('button', { name: /正在分析/ });
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute('aria-busy', 'true');
      expect(screen.getByRole('button', { name: '跑一遍样例' })).toBeDisabled();
    });

    await act(async () => {
      resolve!(mockResult);
      await promise;
    });
  });

  it('lists the agents as not started yet while the request is running', async () => {
    let resolve: (value: typeof mockResult) => void;
    const promise = new Promise<typeof mockResult>((r) => {
      resolve = r;
    });
    mockRunAnalysis.mockReturnValueOnce(promise);
    renderPage();
    fillAndSubmit();

    await waitFor(() => {
      expect(screen.getByText(/仅展示预计链路顺序/)).toBeInTheDocument();
      expect(screen.getByText('请求中')).toBeInTheDocument();
      // 后端没有回传进度，所以四步都是「还没轮到」，不能有一步假装在跑
      expect(screen.getByText('合规清洗').closest('li')).toHaveAttribute('data-state', 'pending');
      expect(screen.getByText('研判质检').closest('li')).toHaveAttribute('data-state', 'pending');
      expect(document.querySelector('[data-state="running"]')).toBeNull();
    });

    await act(async () => {
      resolve!(mockResult);
      await promise;
    });
  });

  it('moves the line along the steps only while a request is really running', async () => {
    const moving = () => document.querySelector('.wb-steps--running');
    // 手机上四步在屏幕下面，滚到了才走
    let top = 2000;
    const place = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, top, 300, 200));
    let reject: (error: Error) => void;
    mockRunAnalysis.mockReturnValueOnce(new Promise((_, r) => {
      reject = r;
    }));
    renderPage();
    expect(moving()).toBeNull();
    fillAndSubmit();
    await waitFor(() => expect(screen.getByRole('button', { name: /正在分析/ })).toHaveAttribute('aria-busy', 'true'));
    expect(moving()).toBeNull();
    top = 300;
    fireEvent.scroll(window);
    expect(moving()).toBeInTheDocument();

    await act(async () => reject!(new Error('连不上')));
    expect(moving()).toBeNull();
    place.mockRestore();
  });
});
