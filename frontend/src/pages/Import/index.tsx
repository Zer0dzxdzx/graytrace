import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Input } from 'antd';
import type { TextAreaRef } from 'antd/es/input/TextArea';
import type { RawIntelImportRequest } from '../../../../contracts/generated/types';
import { runAnalysis } from '../../api/analyze';
import { uploadOcrImage, type OcrImagePayloadResult } from '../../api/ocr';
import Fold from '../../components/Fold';
import { ArrowIcon } from '../../components/Marks';
import { watchScenes } from '../../components/Marks/motion';
import PageHeader from '../../components/PageHeader';
import Section from '../../components/Section';
import StepPager from '../../components/StepPager';
import { AGENT_NAME_LABEL, AGENT_OVERVIEW_DESCRIPTION, AGENT_PIPELINE_ORDER } from '../../constants/agents';
import DEMO_INTEL from '../../constants/demoIntel';
import { useAnalysisStore } from '../../store/analysisStore';
import { messageOf } from '../../utils/errors';
import { alignTexts } from '../../utils/maskDiff';
import BatchList from './BatchList';
import { findProblem, parseInput, type ParsedInput } from './batch';
import FileDrop from './FileDrop';
import './style.css';

const DEMO_INTEL_SAMPLE = JSON.stringify(DEMO_INTEL, null, 2);
const TRIMMED_NOTE = '已裁剪为 content / sourceType / createdAt';
/** 从首页跑样例时，这一页至少停留这么久。结果常常不到 0.1 秒就回来，马上跳走的话屏幕会闪一下。 */
const DEMO_STAY_MS = 900;

const OCR_IMAGE_ACCEPT = '.png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff';
const OCR_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const OCR_ALLOWED_MIME_TYPES = new Set(['image/bmp', 'image/jpeg', 'image/png', 'image/tiff', 'image/webp']);
const OCR_ALLOWED_SUFFIXES = new Set(OCR_IMAGE_ACCEPT.split(','));

interface JsonFile extends ParsedInput {
  name: string;
}

interface PageAlert {
  title: string;
  message: string;
  /** 只是提醒，不是失败 */
  mild?: boolean;
  canRetry?: boolean;
}

function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`;
  return `${Number((value / 1024).toFixed(1))} KB`;
}

function validateOcrFile(file: File): string | null {
  const suffix = `.${file.name.split('.').pop()?.toLowerCase() ?? ''}`;
  if (!OCR_ALLOWED_SUFFIXES.has(suffix) || !OCR_ALLOWED_MIME_TYPES.has(file.type)) {
    return '请上传 PNG、JPG、WEBP、BMP 或 TIFF 图片';
  }
  if (file.size > OCR_IMAGE_MAX_BYTES) return '图片文件不能超过 5MB';
  return null;
}

/** 接在「正在分析…」后面的秒数。命中缓存时几毫秒就跳走了，所以满一秒才出现。 */
function Waited() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return seconds > 0 ? <> {seconds} 秒</> : null;
}

export default function ImportPage() {
  const navigate = useNavigate();
  const lastInput = useAnalysisStore((s) => s.lastInput);
  const lastResult = useAnalysisStore((s) => s.lastResult);

  // 三种来源同时只有一种有内容，后放进来的替换前面的
  const [text, setText] = useState('');
  const [file, setFile] = useState<JsonFile | null>(null);
  const [ocr, setOcr] = useState<OcrImagePayloadResult | null>(null);

  const [loading, setLoading] = useState(false);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [error, setError] = useState<PageAlert | null>(null);
  const [ocrHelpOpen, setOcrHelpOpen] = useState(false);
  const textRef = useRef<TextAreaRef>(null);

  const typed = useMemo(() => (text.trim() ? parseInput(text) : null), [text]);
  const batch = ocr ? { items: ocr.payload, isJson: true, looksBroken: false } : file ?? typed;
  const items = batch?.items ?? [];
  const hasBatch = items.length > 0;
  const problems = items.flatMap((item, i) => {
    const problem = findProblem(item);
    return problem ? [`第 ${i + 1} 条：${problem}`] : [];
  });
  const analyzed = !hasBatch && lastResult && lastInput?.length ? lastInput : null;
  const numbers = useMemo(() => {
    if (!lastInput || !lastResult) return undefined;
    return alignTexts(lastInput.map((item) => item.content), lastResult.cleanIntels.map((item) => item.cleanTextMasked)).map((at) => (at === null ? null : at + 1));
  }, [lastInput, lastResult]);
  const busy = loading || ocrLoading;

  // 分析还没跑完就离开本页的话，结果回来后不能再把人拽走
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // 四步在屏幕里，线才走。手机上点「开始分析」时它们在下面，等着的样子由按钮自己显示
  const steps = useRef<HTMLOListElement>(null);
  const [stepsShown, setStepsShown] = useState(false);
  useEffect(() => (loading ? watchScenes([steps.current!], (_, cue) => setStepsShown(cue !== 'over')) : undefined), [loading]);

  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView?.({ block: 'center' });
  }, [error]);

  function replaceInput(next: { text?: string; file?: JsonFile; ocr?: OcrImagePayloadResult }) {
    setText(next.text ?? '');
    setFile(next.file ?? null);
    setOcr(next.ocr ?? null);
    setError(null);
  }

  async function run(batchItems: RawIntelImportRequest[], openReport = false) {
    setError(null);
    setLoading(true);
    try {
      const [res] = await Promise.all([
        runAnalysis(batchItems),
        openReport ? new Promise((resolve) => { setTimeout(resolve, DEMO_STAY_MS); }) : undefined,
      ]);
      useAnalysisStore.getState().setResult(batchItems, res);
      replaceInput({}); // 这一批已经分析过，不再算「待分析」
      if (alive.current) navigate(openReport && res.report ? `/report/${res.report.id}` : '/clean');
    } catch (err: unknown) {
      const message = messageOf(err, '分析请求失败，请稍后重试');
      setError({ title: '分析失败', message, canRetry: true });
      useAnalysisStore.getState().setError(message);
    } finally {
      setLoading(false);
    }
  }

  function runDemo(openReport = false) {
    replaceInput({ text: DEMO_INTEL_SAMPLE });
    void run(DEMO_INTEL, openReport);
  }

  function handleSubmit() {
    if (hasBatch) {
      void run(items);
      return;
    }
    setError({ title: '还没有内容', message: '先粘贴一段文字，或上传 JSON 文件、截图。手上没有材料，就跑一遍样例。', mild: true });
    textRef.current?.focus();
  }

  // 首页的「跑一遍样例」带着 ?demo=1 进来：直接跑内置样例，跑完打开报告
  const [searchParams, setSearchParams] = useSearchParams();
  const demoStarted = useRef(false);
  useEffect(() => {
    if (searchParams.get('demo') !== '1' || demoStarted.current) return;
    demoStarted.current = true;
    setSearchParams({}, { replace: true });
    runDemo(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleJsonFile(picked: File) {
    if (!picked.name.toLowerCase().endsWith('.json')) {
      setError({ title: '文件没有导入', message: '请选择 .json 文件' });
      return;
    }
    try {
      const parsed = parseInput(await picked.text());
      if (parsed.items.some((item) => item.content) || parsed.items.length > 1) {
        replaceInput({ file: { name: picked.name, ...parsed } });
      } else {
        setError({ title: '文件没有导入', message: `${picked.name} 里没有情报` });
      }
    } catch {
      setError({ title: '文件没有导入', message: '文件读取失败' });
    }
  }

  async function handleImage(picked: File) {
    const invalid = validateOcrFile(picked);
    if (invalid) {
      setError({ title: '截图没有上传', message: invalid });
      return;
    }
    setError(null);
    setOcr(null);
    setOcrLoading(true);
    try {
      const result = await uploadOcrImage(picked);
      if (result.payload.length > 0) replaceInput({ ocr: result });
      else setError({ title: '截图识别失败', message: `${result.fileName} 里没有识别到文字` });
    } catch (err: unknown) {
      setError({ title: '截图识别失败', message: messageOf(err, 'OCR 上传失败，请稍后重试') });
    } finally {
      setOcrLoading(false);
    }
  }

  let list: { title: string; note?: ReactNode; items: RawIntelImportRequest[] };
  if (ocr) {
    list = {
      title: 'OCR 识别结果',
      note: <><span>{ocr.fileName}，{formatBytes(ocr.contentLength)}</span>，<span>脱敏预览</span>，识别模式 <span>{ocr.ocrMode}</span></>,
      items,
    };
  } else if (hasBatch) {
    const note = batch?.isJson ? TRIMMED_NOTE : '整段算一条';
    list = {
      title: `${items.length} 条情报`,
      note: file ? <><span>已加载: {file.name}</span>，<span>{note}</span></> : note,
      items,
    };
  } else if (analyzed) {
    list = { title: `上次分析的 ${analyzed.length} 条情报`, note: '结果还在，可以接着看下一步，也可以换一批情报重新分析。', items: analyzed };
  } else {
    list = { title: `内置样例，${DEMO_INTEL.length} 条`, note: '还没有输入。点「跑一遍样例」，就用这几条跑一遍分析。', items: DEMO_INTEL };
  }

  return (
    <div className={`wb-page${analyzed ? '' : ' import-page--last'}`}>
      <div className="wb-page__main">
        <PageHeader
          title="情报导入"
          subtitle="粘贴聊天记录、群公告或上传 JSON，系统会先做合规脱敏，再抽取实体、绑定证据并给出风险发现。"
          figures={[
            { value: list.items.length, label: hasBatch ? '条待分析' : analyzed ? '条已分析' : '条内置样例' },
            { value: AGENT_PIPELINE_ORDER.length, label: '步分析' },
          ]}
        />

        <Section
          title="粘贴一条情报"
          note={<span id="intel-input-help">聊天记录、群公告或线索描述都可以，整段算一条。要一次放多条，就粘贴 JSON 数组。</span>}
        >
          <Input.TextArea
            ref={textRef}
            id="intel-input-textarea"
            aria-label="情报文本"
            aria-describedby="intel-input-help"
            rows={5}
            placeholder="粘贴情报文本。例如：内部学习群，加备用号 wx_****abc 进群看老师带"
            value={text}
            onChange={(e) => replaceInput({ text: e.target.value })}
            disabled={busy}
          />
          <div className="import-files">
            <FileDrop title="导入 JSON 文件" accept=".json" disabled={busy} onFile={(picked) => void handleJsonFile(picked)}>
              数组里每项一条，只读 content、sourceType、createdAt。
            </FileDrop>
            <FileDrop
              title={ocrLoading ? '正在识别截图…' : '上传截图 OCR'}
              accept={OCR_IMAGE_ACCEPT}
              disabled={busy}
              loading={ocrLoading}
              onFile={(picked) => void handleImage(picked)}
            >
              先识别文字再脱敏，图片 5MB 以内。
            </FileDrop>
          </div>
        </Section>

        <div className="import-run" role="group" aria-label="情报导入操作">
          <button type="button" className={`wb-btn${hasBatch || analyzed ? '' : ' wb-btn--fill'}`} disabled={busy} onClick={() => runDemo()}>
            跑一遍样例
            {hasBatch || analyzed ? null : <ArrowIcon />}
          </button>
          <button
            type="button"
            className={`wb-btn${hasBatch ? ' wb-btn--fill' : ''}`}
            disabled={busy || problems.length > 0}
            aria-disabled={!hasBatch && !loading}
            aria-describedby={hasBatch ? undefined : 'intel-start-hint'}
            aria-busy={loading}
            onClick={handleSubmit}
          >
            {loading ? <span>正在分析…<Waited /></span> : ocr ? '用识别结果开始分析' : '开始分析'}
            {hasBatch && !loading ? <ArrowIcon /> : null}
          </button>
          {hasBatch || busy ? null : <span id="intel-start-hint" className="wb-note">先粘贴文字或上传文件，才能开始分析。</span>}
        </div>

        {error ? (
          <div ref={errorRef} className={`wb-alert import-alert ${error.mild ? 'wb-alert--ink' : 'wb-alert--red'}`} role="alert">
            <strong>{error.title}</strong>
            <p>{error.message}</p>
            {error.canRetry && hasBatch ? (
              <button type="button" className="wb-btn wb-btn--small" onClick={() => void run(items)}>重试</button>
            ) : null}
          </div>
        ) : null}

        {problems.length > 0 ? (
          <div className="wb-alert wb-alert--red import-alert" role="status">
            <strong>{problems.length} 条不能分析，改好再开始</strong>
            <ul>
              {problems.slice(0, 3).map((problem) => <li key={problem}>{problem}</li>)}
              {problems.length > 3 ? <li>另外 {problems.length - 3} 条在下面的列表里标出来了</li> : null}
            </ul>
          </div>
        ) : null}

        {batch?.looksBroken ? (
          <div className="wb-alert wb-alert--ink import-alert" role="status">
            <strong>看起来是 JSON，但格式有误</strong>
            <p>现在会把整段当成一条文字来分析。要拆成多条，先把 JSON 改对。</p>
          </div>
        ) : null}

        <Section
          title={list.title}
          note={list.note}
          extra={hasBatch ? (
            <button
              type="button"
              className="wb-btn wb-btn--small"
              disabled={busy}
              onClick={() => {
                replaceInput({});
                textRef.current?.focus();
              }}
            >
              清空
            </button>
          ) : null}
        >
          {ocr ? (
            <div className="import-ocr-notes">
              {ocr.warnings.length > 0 ? (
                <div className="wb-alert wb-alert--ink">
                  <strong>OCR 环境提示</strong>
                  {ocr.warnings.map((warning) => <p key={warning}>{warning}</p>)}
                </div>
              ) : null}
              <div className="wb-alert">
                <strong>请先核对识别结果</strong>
                <p>OCR 可能漏行或误读，确认关键信息完整后再进入分析。</p>
              </div>
            </div>
          ) : null}
          <BatchList key={list.title} items={list.items} clamp={list.items === typed?.items} numbers={analyzed ? numbers : undefined} />
        </Section>
      </div>

      <aside className="wb-page__side" aria-label="分析步骤与截图识别说明">
        <Section
          title={`${AGENT_PIPELINE_ORDER.length} 步依次处理`}
          note={loading
            ? '等待后端返回真实步骤；下方仅展示预计链路顺序，不代表实时进度。'
            : '提交成功后进入合规清洗，完成脱敏与实体抽取。'}
          extra={loading ? <span className="wb-tag" role="status">请求中</span> : null}
        >
          <ol ref={steps} className={`wb-steps${loading && stepsShown ? ' wb-steps--running' : ''}`}>
            {AGENT_PIPELINE_ORDER.map((agent) => (
              <li key={agent} data-state={loading ? 'pending' : undefined}>
                <strong>{AGENT_NAME_LABEL[agent]}</strong>
                <span>{AGENT_OVERVIEW_DESCRIPTION[agent]}</span>
              </li>
            ))}
          </ol>
        </Section>

        <Section title="图片线索处理" size="small" note="上传本地截图，识别文字后直接进入同一条分析链路。">
          <button
            type="button"
            className="wb-btn wb-btn--small"
            aria-expanded={ocrHelpOpen}
            aria-controls="ocr-help"
            onClick={() => setOcrHelpOpen(!ocrHelpOpen)}
          >
            识别说明
          </button>
          <Fold open={ocrHelpOpen} id="ocr-help" className="import-help">
            <h3>适用场景</h3>
            <ul>
              <li>适合文字清晰、包含转账、联系方式、机器人指令或群公告的聊天截图。</li>
              <li>低清、遮挡、多列界面，或 AI 账号售卖、邮箱账密、sk 等截图可能漏识别。</li>
              <li>识别结果只是预填线索，请先核对关键对象、动作和金额。</li>
            </ul>
            <h3>安全边界</h3>
            <ul>
              <li>不抓取远程图片 URL</li>
              <li>不保存原始图片</li>
            </ul>
            <h3>本地命令</h3>
            <p>本地图片 / 截图 → OCR → 脱敏 → /api/analyze/run payload</p>
            <code className="wb-code">uv run python scripts/ocr_image_payload.py path/to/image.png</code>
            <p>需本机安装 tesseract CLI</p>
          </Fold>
        </Section>
      </aside>

      {analyzed ? <StepPager next={{ to: '/clean', label: '合规清洗' }} /> : null}
    </div>
  );
}
