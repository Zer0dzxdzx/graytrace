import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Upload, Input, Button, Card, Tag, Alert, Skeleton, Spin, Typography, Row, Col } from 'antd';
import type { RawIntelImportRequest } from '../../../../contracts/generated/types';
import { runAnalysis } from '../../api/analyze';
import { uploadOcrImage } from '../../api/ocr';
import type { OcrImagePayloadResult } from '../../api/ocr';
import { useAnalysisStore } from '../../store/analysisStore';
import { AGENT_LOADING_LABEL, AGENT_PIPELINE_ORDER } from '../../constants/agents';
import DEMO_INTEL from '../../constants/demoIntel';

const { TextArea } = Input;
const { Text } = Typography;

const DEMO_INTEL_SAMPLE = JSON.stringify(DEMO_INTEL, null, 2);

const HERO_FLOW_STEPS = ['输入情报', 'Agent 清洗', '证据绑定', '风险研判'];
const OCR_IMAGE_ACCEPT = '.png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff';
const OCR_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const OCR_ALLOWED_MIME_TYPES = new Set([
  'image/bmp',
  'image/jpeg',
  'image/png',
  'image/tiff',
  'image/webp',
]);
const OCR_ALLOWED_SUFFIXES = new Set(OCR_IMAGE_ACCEPT.split(','));

interface ParsedJsonBatch {
  items: RawIntelImportRequest[];
  itemCount: number;
}

function buildIntels(parsed: unknown): RawIntelImportRequest[] {
  const arr: Array<Record<string, unknown>> =
    (!Array.isArray(parsed) && parsed && typeof parsed === 'object')
      ? [parsed as Record<string, unknown>]
      : (parsed as Array<Record<string, unknown>>);
  return arr.map((item) => ({
    content: String(item.content ?? ''),
    sourceType: (item.sourceType as RawIntelImportRequest['sourceType']) ?? 'simulated',
    createdAt: item.createdAt ? String(item.createdAt) : new Date().toISOString(),
  }));
}

function parseJsonBatch(raw: string): ParsedJsonBatch {
  const parsed = JSON.parse(raw);
  const items = buildIntels(parsed);
  return { items, itemCount: items.length };
}

function parseRawInput(raw: string): RawIntelImportRequest[] {
  try {
    return buildIntels(JSON.parse(raw));
  } catch {
    try {
      const cleaned = raw.replace(/,\s*(\}|\])/g, '$1').trim();
      return buildIntels(JSON.parse(cleaned));
    } catch {
      return [{
        content: raw.trim(),
        sourceType: 'simulated' as const,
        createdAt: new Date().toISOString(),
      }];
    }
  }
}

function formatBytes(value: number): string {
  if (value < 1024) {
    return `${value} B`;
  }
  const kb = value / 1024;
  return `${Number.isInteger(kb) ? kb : kb.toFixed(1)} KB`;
}

function validateOcrFile(file: File): string | null {
  const suffix = `.${file.name.split('.').pop()?.toLowerCase() ?? ''}`;
  if (!OCR_ALLOWED_SUFFIXES.has(suffix) || !OCR_ALLOWED_MIME_TYPES.has(file.type)) {
    return '请上传 PNG、JPG、WEBP、BMP 或 TIFF 图片';
  }
  if (file.size > OCR_IMAGE_MAX_BYTES) {
    return '图片文件不能超过 5MB';
  }
  return null;
}

function ImportPage() {
  const navigate = useNavigate();
  const [fileContent, setFileContent] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileItems, setFileItems] = useState<RawIntelImportRequest[] | null>(null);
  const [fileItemCount, setFileItemCount] = useState<number | null>(null);
  const [textValue, setTextValue] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ocrAdvancedOpen, setOcrAdvancedOpen] = useState(false);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrResult, setOcrResult] = useState<OcrImagePayloadResult | null>(null);

  const beforeUpload = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result;
      if (typeof text === 'string') {
        try {
          const parsed = parseJsonBatch(text);
          setFileItems(parsed.items);
          setFileItemCount(parsed.itemCount);
          setFileContent(null);
        } catch {
          setFileItems(null);
          setFileItemCount(null);
          setFileContent(text);
        }
        setFileName(file.name);
        setTextValue('');
        setError(null);
      }
    };
    reader.onerror = () => {
      setError('文件读取失败');
    };
    reader.readAsText(file);
    return false;
  };

  const handleTextChange = (value: string) => {
    setTextValue(value);
    setError(null);
    if (fileContent !== null || fileName !== null) {
      setFileContent(null);
      setFileName(null);
      setFileItems(null);
      setFileItemCount(null);
    }
  };

  const handleLoadDemoAndAnalyze = () => {
    setFileContent(null);
    setFileName(null);
    setFileItems(null);
    setFileItemCount(null);
    setError(null);
    setTextValue(DEMO_INTEL_SAMPLE);
    void submitRaw(DEMO_INTEL_SAMPLE);
  };

  const submitItems = async (items: RawIntelImportRequest[]) => {
    setLoading(true);
    try {
      const res = await runAnalysis(items);
      useAnalysisStore.getState().setResult(items, res);
      navigate('/clean');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '分析请求失败，请稍后重试';
      setError(message);
      useAnalysisStore.getState().setError(message);
    } finally {
      setLoading(false);
    }
  };

  const submitRaw = async (raw: string) => {
    setError(null);

    if (!raw.trim()) {
      setError('请输入或上传 JSON 数据');
      return;
    }

    await submitItems(parseRawInput(raw));
  };

  const handleOcrUpload = async (file: File) => {
    setError(null);
    setOcrResult(null);
    const validationError = validateOcrFile(file);
    if (validationError) {
      setError(validationError);
      return;
    }
    setOcrLoading(true);
    try {
      const result = await uploadOcrImage(file);
      setOcrResult(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'OCR 上传失败，请稍后重试';
      setError(message);
    } finally {
      setOcrLoading(false);
    }
  };

  const handleSubmit = () => {
    if (fileItems) {
      void submitItems(fileItems);
      return;
    }
    void submitRaw(fileContent ?? textValue);
  };

  const handleOcrSubmit = () => {
    if (!ocrResult?.payload.length) {
      setError('请先上传图片并完成 OCR 识别');
      return;
    }
    void submitItems(ocrResult.payload);
  };

  const ocrPreviewText = ocrResult?.payload.map((item) => item.content).join('\n\n') ?? '';

  return (
    <div className="import-stage">
      <section className="import-hero">
        <div className="import-hero__content">
          <Tag className="import-hero__eyebrow">第一步 · 导入线索</Tag>
          <Typography.Title level={1} className="import-hero__title">
            原始情报输入
          </Typography.Title>
          <p className="import-hero__subtitle">
            粘贴聊天记录、群公告或上传 JSON，系统会先做合规脱敏，再抽取实体、绑定证据并给出风险发现。
          </p>
          <div className="import-hero__flow" aria-label="情报分析链路">
            {HERO_FLOW_STEPS.map((step) => (
              <span
                key={step}
                style={
                  step === '输入情报'
                    ? {
                        background: 'rgba(37,99,235,0.14)',
                        border: '1px solid rgba(37,99,235,0.34)',
                        color: '#1d4ed8',
                        boxShadow: '0 10px 28px rgba(37,99,235,0.18)',
                      }
                    : undefined
                }
              >
                {step}
              </span>
            ))}
          </div>
        </div>
        <div className="import-hero__panel" aria-hidden="true">
          <span className="import-hero__orb import-hero__orb--blue" />
          <span className="import-hero__orb import-hero__orb--cyan" />
          <div className="import-hero__metric">
            <strong>4</strong>
            <span>Agent Pipeline</span>
          </div>
          <div className="import-hero__metric">
            <strong>脱敏</strong>
            <span>Masked Fields Only</span>
          </div>
        </div>
      </section>

      <Card className="import-ingest-card p2i-premium-card" style={{ marginBottom: 24 }}>
        <Row gutter={[24, 24]} align="stretch">
          <Col xs={24}>
            <div className="import-panel-heading">
              <span>01</span>
              <div>
                <Typography.Title level={4}>从这里开始</Typography.Title>
                <Text type="secondary">新手建议直接粘贴一条情报；批量样本再使用 JSON 上传。</Text>
              </div>
            </div>

            <Spin spinning={loading}>
              <div className="import-task-grid">
                <div className="import-paste-panel import-paste-panel--primary">
                  <div className="import-paste-panel__heading">
                    <span>推荐</span>
                    <div>
                      <strong>粘贴一条情报</strong>
                      <p id="intel-input-help">聊天记录、群公告或线索描述都可以。</p>
                    </div>
                  </div>
                  <TextArea
                    id="intel-input-textarea"
                    aria-describedby="intel-input-help"
                    rows={4}
                    placeholder="粘贴情报文本。例如：内部学习群，加备用号 wx_****abc 进群看老师带"
                    value={textValue}
                    onChange={(e) => handleTextChange(e.target.value)}
                    disabled={loading}
                    className="import-textarea"
                  />
                </div>

                <div className="import-secondary-panel">
                  <div className="import-secondary-panel__header">
                    <span>JSON</span>
                    <div>
                      <strong>导入 JSON 文件</strong>
                      <p>批量上传 .json 脱敏样本。</p>
                    </div>
                  </div>
                  <Upload.Dragger
                    accept=".json"
                    aria-describedby="json-upload-help"
                    beforeUpload={beforeUpload}
                    disabled={loading}
                    maxCount={1}
                    showUploadList={false}
                    className="import-upload-zone"
                  >
                    <div className="import-upload-zone__content">
                      <span className="import-upload-zone__icon">JSON</span>
                      <div>
                        <p className="ant-upload-text">点击上传 JSON 文件</p>
                        <p id="json-upload-help" className="visually-hidden">
                          点击选择 JSON 文件，或把 JSON 文件拖拽到此处上传。
                        </p>
                        <div className="import-upload-zone__actions" aria-hidden="true">
                          <span>点击选择文件</span>
                          <span>拖拽到此处</span>
                        </div>
                        <p className="import-upload-zone__hint">字段会在提交前统一解析。</p>
                      </div>
                    </div>
                  </Upload.Dragger>

                  {fileName && (
                    <div className="import-file-loaded">
                      <strong>已加载: {fileName}</strong>
                      {fileItemCount !== null && (
                        <div className="import-file-loaded__meta">
                          <Tag color="blue" style={{ margin: 0 }}>{fileItemCount} 条情报</Tag>
                          <span>已裁剪为 content / sourceType / createdAt</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </Spin>

            <div className="import-actions import-actions--primary" aria-label="情报导入操作">
              <div className="import-actions__buttons">
                <Button
                  type="primary"
                  size="large"
                  onClick={handleSubmit}
                  loading={loading}
                  disabled={loading}
                  className="import-actions__primary"
                >
                  开始分析
                </Button>
                <Button
                  size="large"
                  onClick={handleLoadDemoAndAnalyze}
                  disabled={loading}
                  className="import-actions__secondary"
                >
                  载入示例并进入分析流程
                </Button>
              </div>
              <div className="import-actions__copy">
                <span>下一步</span>
                <strong>Agent 清洗</strong>
                <p>提交成功后进入 Agent 清洗，完成脱敏与实体抽取。</p>
              </div>
            </div>
          </Col>
        </Row>
      </Card>

      <Card className="import-ingest-card p2i-premium-card" style={{ marginBottom: 24 }}>
        <div className="import-panel-heading" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
            <span style={{ display: 'inline-flex', width: 34, height: 34, alignItems: 'center', justifyContent: 'center', flex: '0 0 auto', borderRadius: 12, background: 'rgba(37, 99, 235, 0.1)', color: '#2563eb', fontSize: 12, fontWeight: 800 }}>02</span>
            <div>
              <Typography.Title level={4}>图片线索处理</Typography.Title>
              <Text type="secondary">上传本地截图，识别文字后直接进入同一条分析链路。</Text>
            </div>
          </div>
          <div className="import-advanced-usage" style={{ flexShrink: 0 }}>
            <Button
              type="link"
              onClick={() => setOcrAdvancedOpen((open) => !open)}
              aria-expanded={ocrAdvancedOpen}
              style={{ padding: 0, height: 'auto', fontWeight: 700 }}
            >
              识别说明
            </Button>
            <Text type="secondary">查看适用场景、安全边界和离线命令。</Text>
          </div>
        </div>

        <div className="import-ocr-panel">
          <div className="import-ocr-panel__copy">
            <strong>上传截图 OCR</strong>
            <p>本地截图识别后会先脱敏，再作为线索进入分析。</p>
          </div>
          <Spin spinning={ocrLoading}>
            <Upload.Dragger
              accept={OCR_IMAGE_ACCEPT}
              aria-describedby="ocr-upload-help"
              beforeUpload={(file) => {
                void handleOcrUpload(file);
                return false;
              }}
              disabled={loading || ocrLoading}
              maxCount={1}
              showUploadList={false}
              className="import-upload-zone import-ocr-upload"
            >
              <div className="import-upload-zone__content">
                <span className="import-upload-zone__icon">IMG</span>
                <div>
                  <p className="ant-upload-text">点击上传截图</p>
                  <p id="ocr-upload-help" className="visually-hidden">
                    点击选择本地图片文件，或把图片拖拽到此处上传识别。
                  </p>
                  <div className="import-upload-zone__actions" aria-hidden="true">
                    <span>本地截图</span>
                    <span>PNG / JPG / WEBP</span>
                  </div>
                  <p className="import-upload-zone__hint">图片仅用于本次 OCR 预处理。</p>
                </div>
              </div>
            </Upload.Dragger>
          </Spin>
        </div>

        {ocrResult && (
          <div className="import-ocr-result">
            <div className="import-ocr-result__header">
              <div>
                <strong>OCR 识别结果</strong>
                <span>
                  {ocrResult.fileName} · {formatBytes(ocrResult.contentLength)}
                </span>
              </div>
              <div className="import-ocr-result__tags">
                <Tag color="green" style={{ margin: 0 }}>脱敏预览</Tag>
                <Tag color={ocrResult.warnings.length ? 'gold' : 'blue'} style={{ margin: 0 }}>
                  {ocrResult.ocrMode}
                </Tag>
              </div>
            </div>
            {ocrResult.warnings.length > 0 && (
              <Alert
                type="warning"
                showIcon
                message="OCR 环境提示"
                description={(
                  <div className="import-ocr-warning-list">
                    {ocrResult.warnings.map((warning) => (
                      <span key={warning}>{warning}</span>
                    ))}
                  </div>
                )}
              />
            )}
            <Alert
              type="info"
              showIcon
              message="请先核对识别结果"
              description="OCR 可能漏行或误读，确认关键信息完整后再进入分析。"
            />
            <pre>{ocrPreviewText}</pre>
            <Button
              type="primary"
              onClick={handleOcrSubmit}
              loading={loading}
              disabled={loading || ocrLoading}
            >
              用识别结果开始分析
            </Button>
          </div>
        )}

        {ocrAdvancedOpen && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr',
              gap: 16,
              alignItems: 'stretch',
              marginTop: 14,
            }}
          >
            <div
              style={{
                padding: 16,
                borderRadius: 14,
                border: '1px solid rgba(37,99,235,0.12)',
                background: '#f8fafc',
              }}
            >
              <div className="import-ocr-boundaries" aria-label="OCR 功能界限">
                <span>适合文字清晰、包含转账、联系方式、机器人指令或群公告的聊天截图。</span>
                <span>低清、遮挡、多列界面，或 AI 账号售卖、邮箱账密、sk 等截图可能漏识别。</span>
                <span>识别结果只是预填线索，请先核对关键对象、动作和金额。</span>
              </div>
              <div className="import-advanced-boundaries">
                {['不抓取远程图片 URL', '不保存原始图片'].map((item) => (
                  <div key={item} className="import-advanced-boundary">
                    <Tag color="blue" style={{ margin: 0 }}>安全边界</Tag>
                    <Text>{item}</Text>
                  </div>
                ))}
              </div>
              <Text type="secondary" style={{ display: 'block', marginBottom: 8 }}>
                本地图片 / 截图 → OCR → 脱敏 → /api/analyze/run payload
              </Text>
              <Text type="secondary" style={{ display: 'block', marginBottom: 8 }}>
                本地命令
              </Text>
              <Text
                code
                style={{
                  display: 'block',
                  whiteSpace: 'normal',
                  wordBreak: 'break-word',
                  lineHeight: 1.7,
                }}
              >
                uv run python scripts/ocr_image_payload.py path/to/image.png
              </Text>
              <Text type="secondary" style={{ display: 'block', marginTop: 8 }}>
                需本机安装 tesseract CLI
              </Text>
            </div>
          </div>
        )}
      </Card>

      {/* Error */}
      {error && (
        <Alert type="error" message={error} closable onClose={() => setError(null)} style={{ marginBottom: 24 }} />
      )}

      {/* Loading */}
      {loading && (
        <Card className="import-loading-card p2i-premium-card" style={{ marginBottom: 24 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, marginBottom: 18 }}>
            <div>
              <Typography.Title level={5} style={{ margin: 0 }}>分析链路预热中</Typography.Title>
              <Text type="secondary">等待后端返回真实 Agent 步骤；下方仅展示预计链路顺序，不代表实时进度。</Text>
            </div>
            <Tag color="default">请求中</Tag>
          </div>
          <Row gutter={[14, 14]} style={{ marginBottom: 18 }}>
            {AGENT_PIPELINE_ORDER.map((agentName) => (
              <Col xs={24} sm={12} lg={6} key={agentName}>
                <div
                  style={{
                    border: '1px solid rgba(148,163,184,0.18)',
                    background: '#fafbfc',
                    borderRadius: 14,
                    padding: 14,
                  }}
                >
                  <Text strong>{AGENT_LOADING_LABEL[agentName]}</Text>
                  <div style={{ marginTop: 8 }}>
                    <Skeleton.Input active size="small" style={{ width: '100%' }} />
                  </div>
                </div>
              </Col>
            ))}
          </Row>
          <Skeleton active paragraph={{ rows: 3 }} />
        </Card>
      )}
    </div>
  );
}

export default ImportPage;
