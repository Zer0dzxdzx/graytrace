import { Fragment, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { RawIntelImportRequest } from '../../../../contracts/generated/types';
import { runAnalysis } from '../../api/analyze';
import EmptyState from '../../components/EmptyState';
import Fold from '../../components/Fold';
import { ArrowIcon } from '../../components/Marks';
import PageHeader from '../../components/PageHeader';
import Section from '../../components/Section';
import DEMO_INTEL from '../../constants/demoIntel';
import { useAnalysisStore } from '../../store/analysisStore';
import { messageOf } from '../../utils/errors';
import { formatTime } from '../../utils/time';
import './styles.css';

interface CollectorSource {
  key: string;
  label: string;
  category: string;
  module: string;
  complianceNote: string;
  inputHint: string;
}

interface CollectorRunSummary {
  date: string;
  itemCount: number;
  fallbackCount: number;
  sources: Record<string, string>;
  durationMs?: number | null;
  generatedAt?: string | null;
}

interface CollectorRunItem {
  id: string;
  content: string;
  sourceType: string;
  createdAt: string;
  collection: {
    sourcePlatform: string;
    sourceUrlMasked: string;
    collectedAt: string;
    collectorMethod: string;
    complianceRef: string;
    licenseNote: string;
  };
}

interface Envelope<T> {
  ok: true;
  data: T;
}

interface PageData {
  authorized: CollectorSource[];
  publicOsint: CollectorSource[];
  runs: CollectorRunSummary[];
}

const DEMO_KEY = 'demo';

const FLOW_STEPS = ['情报源选择', '合规授权预检', '采集并保存', '载入分析链路'];

/** 采集脚本写的状态，见 backend/collectors。以后有新的就原样写出来 */
const STATUS_LABELS: Record<string, string> = {
  ok: '正常',
  ok_fallback: '用了备用样本',
  ok_partial: '只采到一部分',
  empty_run: '没有采到内容',
};

const CATEGORY_LABELS: Record<string, string> = { im: 'IM', social: '社交', forum: '论坛', osint: 'OSINT' };

const AUTHORIZED_SOURCE_KEYS = new Set(['telegram_export', 'x_api', 'forum_rss']);

const OFFICIAL_SOURCE_COVERAGE = [
  {
    source: 'IM / Telegram',
    implementation: 'Telegram 授权导出',
    status: '已实现',
    note: '只处理用户授权导出文件，不登录、不抓取非授权群组。',
  },
  {
    source: 'X / Twitter',
    implementation: 'X 官方 API',
    status: '已实现',
    note: '通过 bearer token 调用官方 Recent Search API，不硬编码密钥。',
  },
  {
    source: '论坛',
    implementation: 'RSS + robots 预检',
    status: '已实现',
    note: '标准 RSS feed 入口，采集前检查 robots.txt。',
  },
  {
    source: '公众号',
    implementation: 'ThreatHunter 公开资料替代',
    status: '部分覆盖',
    note: '目前使用公开安全研究元数据兜底，不抓取私域正文。',
  },
  {
    source: '贴吧 / 短视频 / 二手平台',
    implementation: 'API / 授权导入预留',
    status: '未直接接入',
    note: '保留合规接入边界，后续只走官方 API 或授权导入。',
  },
];

function isAuthorizedBatch(run: CollectorRunSummary): boolean {
  return Object.keys(run.sources).some((key) => AUTHORIZED_SOURCE_KEYS.has(key));
}

async function readJson<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`请求失败: ${response.status}`);
  return ((await response.json()) as Envelope<T>).data;
}

/** 完整采到的来源占几成；一个批次都没有时算不出来。 */
function readyPercent(runs: CollectorRunSummary[]): string {
  const statuses = runs.flatMap((run) => Object.values(run.sources));
  if (statuses.length === 0) return '—';
  return `${Math.round((statuses.filter((status) => status === 'ok').length / statuses.length) * 100)}%`;
}

const fallbackNote = (run: CollectorRunSummary) => (run.fallbackCount > 0 ? `，${run.fallbackCount} 条备用样本` : '');

/** 路径太长时只在斜杠后面换行 */
function Path({ children }: { children: string }) {
  return <>{children.split(/(?<=\/)/).map((part, i) => <Fragment key={i}>{i > 0 ? <wbr /> : null}{part}</Fragment>)}</>;
}

function BatchKind({ run }: { run: CollectorRunSummary }) {
  return isAuthorizedBatch(run)
    ? <span className="wb-tag">授权采集，可分析</span>
    : <span className="wb-meta">OSINT，元数据</span>;
}

function SourceTable({ sources, label }: { sources: CollectorSource[]; label: string }) {
  if (sources.length === 0) return <p className="wb-note">后端没有登记这一类通道</p>;
  return (
    <table className="wb-table coll-table coll-sources" aria-label={label}>
      <thead>
        <tr><th>通道</th><th>合规说明</th><th>输入与模块</th></tr>
      </thead>
      <tbody>
        {sources.map((source) => (
          <tr key={source.key}>
            <td>
              {/* 后端用「 · 」分隔，这套字体里点和后面的字会挤在一起 */}
              <strong>{source.label.replace(' · ', '，')}</strong>
              <small><span>{CATEGORY_LABELS[source.category] ?? source.category}</span>，{source.key}</small>
            </td>
            <td>{source.complianceNote}</td>
            <td>
              <Path>{source.inputHint}</Path>
              <code className="wb-code">{source.module}</code>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ItemTable({ items, date }: { items: CollectorRunItem[]; date: string }) {
  return (
    <table className="wb-table coll-table coll-items" aria-label={`${date} 批次的 ${items.length} 条情报`}>
      <thead>
        <tr><th>内容</th><th>来源</th><th>合规依据与许可</th></tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.id}>
            <td>
              {item.content}
              <small>{item.id}</small>
            </td>
            <td>
              <strong>{item.collection.sourcePlatform}</strong>
              <small>{item.collection.sourceUrlMasked}</small>
            </td>
            <td>
              <small>{item.collection.complianceRef}</small>
              <small>{item.collection.licenseNote}</small>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function CollectorsPage() {
  const navigate = useNavigate();
  const [pageData, setPageData] = useState<PageData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const [openDate, setOpenDate] = useState<string | null>(null);
  const [runItems, setRunItems] = useState<Record<string, CollectorRunItem[]>>({});
  const [itemsError, setItemsError] = useState<{ date: string; message: string } | null>(null);

  // 正在分析的批次日期，或 DEMO_KEY
  const [running, setRunning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    Promise.all([
      readJson<Omit<PageData, 'runs'>>('/api/collectors/sources'),
      readJson<Pick<PageData, 'runs'>>('/api/collectors/runs'),
    ]).then(
      ([sources, { runs }]) => {
        if (!cancelled) setPageData({ ...sources, runs });
      },
      (err: unknown) => {
        if (!cancelled) setLoadError(messageOf(err, '采集中心数据加载失败'));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // 分析还没跑完就离开本页的话，结果回来后不能再把人拽走
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView?.({ block: 'center' });
  }, [error]);

  async function fetchItems(date: string): Promise<CollectorRunItem[]> {
    if (runItems[date]) return runItems[date];
    const { items } = await readJson<{ items: CollectorRunItem[] }>(`/api/collectors/runs/${date}`);
    setRunItems((current) => ({ ...current, [date]: items }));
    return items;
  }

  async function showItems(date: string) {
    setOpenDate(date);
    setItemsError(null);
    try {
      await fetchItems(date);
    } catch (err: unknown) {
      setItemsError({ date, message: messageOf(err, '采集批次加载失败') });
    }
  }

  async function analyze(key: string, getInput: () => Promise<RawIntelImportRequest[]>) {
    setRunning(key);
    setError(null);
    try {
      const input = await getInput();
      const result = await runAnalysis(input);
      useAnalysisStore.getState().setResult(input, result);
      if (alive.current) navigate('/dashboard');
    } catch (err: unknown) {
      const message = messageOf(err, '载入分析失败');
      setError(message);
      useAnalysisStore.getState().setError(message);
    } finally {
      setRunning(null);
    }
  }

  const analyzeDemo = () => void analyze(DEMO_KEY, async () => DEMO_INTEL);
  const analyzeBatch = (date: string) => void analyze(date, async () => (await fetchItems(date)).map((item) => ({
    content: item.content,
    sourceType: item.sourceType as RawIntelImportRequest['sourceType'],
    createdAt: item.createdAt,
  })));

  const runs = pageData?.runs ?? [];
  const latest = runs[0];
  // 最近一批能分析就主推它，不能就主推样例
  const latestIsMain = Boolean(latest && isAuthorizedBatch(latest));
  const waiting = <p className="wb-note" role="status">{loadError ? '没有加载出来' : '正在加载…'}</p>;

  return (
    <div className="wb-page coll-page">
      <div className="wb-page__main">
        <PageHeader
          title="采集中心"
          subtitle={pageData
            ? `${pageData.authorized.length} 类授权通道，${pageData.publicOsint.length} 类公开来源，采集前都先检查授权和 robots.txt。`
            : '授权通道和公开来源，采集前都先检查授权和 robots.txt。'}
          figures={[
            { value: pageData ? pageData.authorized.length + pageData.publicOsint.length : '—', label: '个合规情报源' },
            { value: pageData ? pageData.authorized.length : '—', label: '条授权采集通道' },
            { value: pageData ? runs.reduce((sum, run) => sum + run.itemCount, 0) : '—', label: '条原始情报' },
            { value: readyPercent(runs), label: '情报源就绪' },
          ]}
        />

        {loadError ? (
          <div className="wb-alert wb-alert--red coll-alert" role="alert">
            <strong>采集中心加载失败</strong>
            <p>{loadError}</p>
            <button type="button" className="wb-btn wb-btn--small" onClick={() => setAttempt(attempt + 1)}>重新加载</button>
          </div>
        ) : null}
        {error ? (
          <div ref={errorRef} className="wb-alert wb-alert--red coll-alert" role="alert">
            <strong>分析失败</strong>
            <p>{error}</p>
          </div>
        ) : null}

        <Section
          title="采集批次"
          note="从 data/samples/collected 读取已脱敏批次。用备用样本、只采到一部分或没采到内容的来源，都不算就绪。"
        >
          {!pageData ? waiting : runs.length === 0 ? (
            <EmptyState title="暂无采集批次">采集结果保存以后，这里按日期列出每一批，可以逐条查看，也可以整批送去分析。</EmptyState>
          ) : (
            <ol className="coll-runs">
              {runs.map((run) => {
                const open = openDate === run.date;
                return (
                  <li key={run.date}>
                    <button
                      type="button"
                      className="coll-run"
                      aria-expanded={open}
                      onClick={() => (open ? setOpenDate(null) : void showItems(run.date))}
                    >
                      <strong>{run.date}</strong>
                      <span className="coll-run__count">{run.itemCount} 条{fallbackNote(run)}</span>
                      <BatchKind run={run} />
                      <span className="coll-run__sources">
                        {Object.entries(run.sources).map(([source, status]) => (
                          <span key={source} className={status.startsWith('ok') ? undefined : 'coll-run__bad'}>{source} {STATUS_LABELS[status] ?? status}</span>
                        ))}
                      </span>
                      <span className="coll-run__time">{typeof run.durationMs === 'number' ? `用时 ${(run.durationMs / 1000).toFixed(1)} s` : null}</span>
                      <span className="coll-run__toggle">{open ? '收起' : '查看条目'}</span>
                    </button>
                    <Fold open={open} className="coll-run__panel">
                      <div className="coll-run__bar">
                        <span className="wb-note">
                          生成时间 {run.generatedAt ? formatTime(run.generatedAt) : '—'}，状态代码 {Object.entries(run.sources).map(([source, status]) => `${source}: ${status}`).join('，')}
                        </span>
                        <button
                          type="button"
                          className="wb-btn wb-btn--small"
                          disabled={running !== null || run.itemCount === 0}
                          aria-busy={running === run.date}
                          onClick={() => analyzeBatch(run.date)}
                        >
                          {running === run.date ? '正在分析…' : '分析这一批'}
                        </button>
                      </div>
                      {itemsError?.date === run.date ? (
                        <div className="wb-alert wb-alert--red" role="alert">
                          <strong>条目加载失败</strong>
                          <p>{itemsError.message}</p>
                          <button type="button" className="wb-btn wb-btn--small" onClick={() => void showItems(run.date)}>重试</button>
                        </div>
                      ) : runItems[run.date]?.length ? (
                        <ItemTable items={runItems[run.date]} date={run.date} />
                      ) : (
                        <p className="wb-note" role="status">{runItems[run.date] ? '这一批里没有条目' : '正在加载…'}</p>
                      )}
                    </Fold>
                  </li>
                );
              })}
            </ol>
          )}
        </Section>

        <Section title="授权采集通道" note="用户授权、官方 API、标准 RSS，不登录、不绕过、不抓取非授权空间。">
          {pageData ? <SourceTable sources={pageData.authorized} label="授权采集通道" /> : waiting}
        </Section>

        <Section title="公开 OSINT 兜底通道" note="仅使用公开元数据和已脱敏落盘样本，为离线演示提供稳定兜底。">
          {pageData ? <SourceTable sources={pageData.publicOsint} label="公开 OSINT 兜底通道" /> : waiting}
        </Section>

        <Section title="官方来源覆盖矩阵" note="不绕过平台权限，只处理授权或公开元数据。">
          <table className="wb-table coll-table coll-coverage" aria-label="官方来源覆盖矩阵">
            <thead>
              <tr><th>官方来源</th><th>当前实现</th><th>状态</th><th>合规边界</th></tr>
            </thead>
            <tbody>
              {OFFICIAL_SOURCE_COVERAGE.map((item) => (
                <tr key={item.source}>
                  <td><strong>{item.source}</strong></td>
                  <td>{item.implementation}</td>
                  <td>{item.status === '已实现' ? <strong>{item.status}</strong> : item.status}</td>
                  <td>{item.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      </div>

      <aside className="wb-page__side" aria-label="载入分析与采集步骤">
        <Section title="最近批次" label="最近批次快捷载入" className="coll-latest">
          {latest ? (
            <div className="coll-latest__what">
              <p><strong>{latest.date}</strong> <span>{latest.itemCount} 条{fallbackNote(latest)}</span></p>
              <BatchKind run={latest} />
              <p className="wb-note">
                {isAuthorizedBatch(latest) ? '授权采集的情报，一键送去分析。' : '脱敏元数据 / 公开源描述，仅展示合规采集流程。'}
              </p>
            </div>
          ) : pageData ? <p className="wb-note">还没有批次，可以先跑一遍内置样例。</p> : waiting}
          <div className="wb-actions">
            <button
              type="button"
              className={`wb-btn${latestIsMain ? '' : ' wb-btn--fill'}`}
              disabled={running !== null}
              aria-busy={running === DEMO_KEY}
              onClick={analyzeDemo}
            >
              {running === DEMO_KEY ? '正在分析…' : '跑一遍样例'}
            </button>
            {latest ? (
              <button
                type="button"
                className={`wb-btn${latestIsMain ? ' wb-btn--fill' : ''}`}
                disabled={running !== null || latest.itemCount === 0}
                aria-busy={running === latest.date}
                onClick={() => analyzeBatch(latest.date)}
              >
                {running === latest.date ? '正在分析…' : <>分析最近一批<ArrowIcon /></>}
              </button>
            ) : null}
          </div>
        </Section>

        <Section title="具体运行步骤" size="small">
          <ol className="wb-steps">
            {FLOW_STEPS.map((step) => <li key={step}><strong>{step}</strong></li>)}
          </ol>
        </Section>
      </aside>
    </div>
  );
}
