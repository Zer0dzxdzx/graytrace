import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Card, Collapse, Empty, Row, Col, Space, Table, Tag, Tooltip, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { RawIntelImportRequest } from '../../../../contracts/generated/types';
import { runAnalysis, type AnalysisRunResult } from '../../api/analyze';
import { useAnalysisStore } from '../../store/analysisStore';
import KpiCard from '../../components/KpiCard';
import DEMO_INTEL from '../../constants/demoIntel';
import './styles.css';

const { Paragraph, Text, Title } = Typography;

const HERO_FLOW_STEPS = ['情报源选择', '合规授权预检', '批量采集落盘', '载入分析链路'];

type CollectorCategory = 'im' | 'social' | 'forum' | 'osint';

interface CollectorSource {
  key: string;
  label: string;
  category: CollectorCategory;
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

interface CollectorSourcesEnvelope {
  ok: true;
  data: {
    authorized: CollectorSource[];
    publicOsint: CollectorSource[];
  };
}

interface CollectorRunsEnvelope {
  ok: true;
  data: {
    runs: CollectorRunSummary[];
  };
}

interface CollectorRunDetailEnvelope {
  ok: true;
  data: {
    date: string;
    generatedAt?: string | null;
    items: CollectorRunItem[];
  };
}

interface PageData {
  authorized: CollectorSource[];
  publicOsint: CollectorSource[];
  runs: CollectorRunSummary[];
}

const CATEGORY_COLORS: Record<CollectorCategory, string> = {
  im: 'blue',
  social: 'cyan',
  forum: 'green',
  osint: 'gold',
};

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
] as const;

function isAuthorizedBatch(run: CollectorRunSummary): boolean {
  return Object.keys(run.sources).some((k) => AUTHORIZED_SOURCE_KEYS.has(k));
}

function formatDuration(ms?: number | null) {
  if (typeof ms !== 'number') return '-';
  return `${(ms / 1000).toFixed(1)}s`;
}

async function readJson<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) {
    throw new Error(`请求失败: ${response.status}`);
  }
  return response.json() as Promise<T>;
}

function SourceCard({ source }: { source: CollectorSource }) {
  return (
    <Card className="collectors-source-card p2i-premium-card" size="small">
      <div className="collectors-source-card__topline">
        <Tag color={CATEGORY_COLORS[source.category]}>{source.category}</Tag>
        <Text type="secondary">{source.key}</Text>
      </div>
      <Title level={5}>{source.label}</Title>
      <Tooltip title={source.complianceNote} trigger={['hover', 'focus']}>
        <Paragraph className="collectors-source-card__note" tabIndex={0}>
          {source.complianceNote}
        </Paragraph>
      </Tooltip>
      <div className="collectors-source-card__meta">
        <Text type="secondary">模块</Text>
        <Text code>{source.module}</Text>
      </div>
      <div className="collectors-source-card__meta">
        <Text type="secondary">输入</Text>
        <Text>{source.inputHint}</Text>
      </div>
    </Card>
  );
}

function CollectorsPage() {
  const navigate = useNavigate();
  const [pageData, setPageData] = useState<PageData | null>(null);
  const [runItems, setRunItems] = useState<Record<string, CollectorRunItem[]>>({});
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [loadingPage, setLoadingPage] = useState(true);
  const [loadingDate, setLoadingDate] = useState<string | null>(null);
  const [loadingAnalysis, setLoadingAnalysis] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadInitialData() {
      setLoadingPage(true);
      setError(null);
      try {
        const [sources, runs] = await Promise.all([
          readJson<CollectorSourcesEnvelope>('/api/collectors/sources'),
          readJson<CollectorRunsEnvelope>('/api/collectors/runs'),
        ]);
        if (!cancelled) {
          setPageData({
            authorized: sources.data.authorized,
            publicOsint: sources.data.publicOsint,
            runs: runs.data.runs,
          });
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '采集中心数据加载失败');
        }
      } finally {
        if (!cancelled) {
          setLoadingPage(false);
        }
      }
    }

    loadInitialData();
    return () => {
      cancelled = true;
    };
  }, []);

  async function ensureRunItems(date: string): Promise<CollectorRunItem[]> {
    if (runItems[date]) return runItems[date];

    setLoadingDate(date);
    setError(null);
    try {
      const detail = await readJson<CollectorRunDetailEnvelope>(`/api/collectors/runs/${date}`);
      setRunItems((current) => ({ ...current, [date]: detail.data.items }));
      return detail.data.items;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '采集批次加载失败';
      setError(message);
      throw err;
    } finally {
      setLoadingDate(null);
    }
  }

  async function handleLoadToAnalysis(dateOverride?: string) {
    const date = dateOverride ?? selectedDate ?? pageData?.runs[0]?.date;
    if (!date) return;

    setLoadingAnalysis(true);
    setError(null);
    try {
      const items = await ensureRunItems(date);
      const payload = items.map((item) => ({
        content: item.content,
        sourceType: item.sourceType,
        createdAt: item.createdAt,
      })) as RawIntelImportRequest[];
      const result: AnalysisRunResult = await runAnalysis(payload);
      useAnalysisStore.getState().setResult(payload, result);
      navigate('/dashboard');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '载入分析失败';
      setError(message);
      useAnalysisStore.getState().setError(message);
    } finally {
      setLoadingAnalysis(false);
    }
  }

  async function handleLoadDemoAnalysis() {
    setDemoLoading(true);
    setError(null);
    try {
      const result: AnalysisRunResult = await runAnalysis(DEMO_INTEL);
      useAnalysisStore.getState().setResult(DEMO_INTEL, result);
      navigate('/dashboard');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Demo 分析失败';
      setError(message);
      useAnalysisStore.getState().setError(message);
    } finally {
      setDemoLoading(false);
    }
  }

  const columns: ColumnsType<CollectorRunItem> = useMemo(() => [
    {
      title: 'id',
      dataIndex: 'id',
      width: 230,
      ellipsis: true,
      render: (value: string) => <Text code>{value}</Text>,
    },
    {
      title: 'sourcePlatform',
      dataIndex: ['collection', 'sourcePlatform'],
      width: 140,
      render: (value: string) => <Tag>{value}</Tag>,
    },
    {
      title: '内容预览',
      dataIndex: 'content',
      ellipsis: true,
      render: (value: string) => (
        <Paragraph className="collectors-item-preview" ellipsis={{ rows: 2, expandable: false }}>
          {value}
        </Paragraph>
      ),
    },
    {
      title: 'sourceUrlMasked',
      dataIndex: ['collection', 'sourceUrlMasked'],
      width: 220,
      ellipsis: true,
      render: (value: string) => <Text>{value}</Text>,
    },
    {
      title: 'complianceRef',
      dataIndex: ['collection', 'complianceRef'],
      width: 220,
      ellipsis: true,
      render: (value: string) => <Text>{value}</Text>,
    },
    {
      title: 'licenseNote',
      dataIndex: ['collection', 'licenseNote'],
      width: 220,
      ellipsis: true,
      render: (value: string) => <Text>{value}</Text>,
    },
  ], []);

  const kpiStats = useMemo(() => {
    const authorized = pageData?.authorized.length ?? 0;
    const publicOsint = pageData?.publicOsint.length ?? 0;
    const totalSources = authorized + publicOsint;
    const itemTotal = (pageData?.runs ?? []).reduce((sum, run) => sum + run.itemCount, 0);
    const sourceStatuses = (pageData?.runs ?? []).flatMap((run) => Object.values(run.sources));
    const okCount = sourceStatuses.filter((status) => status.startsWith('ok')).length;
    const readyPct = sourceStatuses.length === 0
      ? null
      : Math.round((okCount / sourceStatuses.length) * 100);
    return { totalSources, authorized, itemTotal, readyPct };
  }, [pageData]);

  const runPanels = useMemo(() => {
    if (!pageData?.runs.length) return [];

    return pageData.runs.map((run) => ({
      key: run.date,
      label: (
        <div className="collectors-run-label">
          <strong>{run.date}</strong>
          <Tag color="blue">{run.itemCount} 条</Tag>
          <Tag color={run.fallbackCount > 0 ? 'orange' : 'green'}>{run.fallbackCount} fallback</Tag>
          <Text type="secondary">{formatDuration(run.durationMs)}</Text>
          <span className="collectors-run-label__sources">
            {Object.entries(run.sources).map(([source, status]) => (
              <Tag key={source}>{source}: {status}</Tag>
            ))}
          </span>
        </div>
      ),
      children: (
        <div className="collectors-run-panel">
          <div className="collectors-run-panel__actions">
            <Space>
              <Text type="secondary">generatedAt: {run.generatedAt ?? '-'}</Text>
              {isAuthorizedBatch(run)
                ? <Tag color="blue" style={{ fontSize: 11 }}>授权采集 · 可分析</Tag>
                : <Tag color="default" style={{ fontSize: 11 }}>OSINT · 元数据</Tag>}
            </Space>
            <Button
              onClick={() => handleLoadToAnalysis(run.date)}
              loading={loadingAnalysis && selectedDate === run.date}
            >
              一键载入到分析
            </Button>
          </div>
          <Table
            rowKey="id"
            size="small"
            columns={columns}
            dataSource={runItems[run.date] ?? []}
            loading={loadingDate === run.date}
            pagination={false}
            scroll={{ x: 1180 }}
          />
        </div>
      ),
    }));
  }, [columns, loadingAnalysis, loadingDate, pageData?.runs, runItems, selectedDate]);

  return (
    <div className="collectors-stage">
      <section className="collectors-hero">
        <div className="collectors-hero__content">
          <Title level={1} className="collectors-hero__title">采集中心</Title>
          <p className="collectors-hero__subtitle">
            3 类授权通道 + 3 类公开 OSINT，全部 robots/授权预检
          </p>
        </div>
        <div className="collectors-hero__steps">
          <span className="collectors-hero__steps-label">具体运行步骤</span>
          <div className="collectors-hero__steps-list">
            {HERO_FLOW_STEPS.map((step, i) => (
              <div key={step} className="collectors-hero__step">
                <span className="collectors-hero__step-num">{String(i + 1).padStart(2, '0')}</span>
                <span className="collectors-hero__step-name">{step}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <Row gutter={[16, 16]} className="collectors-kpi-row" aria-label="采集中心关键指标">
        <Col xs={12} md={6}>
          <KpiCard
            title="合规情报源"
            value={pageData ? kpiStats.totalSources : '-'}
            subtitle="3 授权 + 3 公开 OSINT"
          />
        </Col>
        <Col xs={12} md={6}>
          <KpiCard
            title="授权采集通道"
            value={pageData ? kpiStats.authorized : '-'}
            subtitle="IM · 社交 · 论坛"
          />
        </Col>
        <Col xs={12} md={6}>
          <KpiCard
            title="原始情报条目"
            value={pageData ? kpiStats.itemTotal : '-'}
            subtitle={pageData ? `已采集 ${pageData.runs.length} 批` : '加载中'}
          />
        </Col>
        <Col xs={12} md={6}>
          <KpiCard
            title="情报源就绪"
            value={kpiStats.readyPct === null ? '-' : `${kpiStats.readyPct}%`}
            subtitle="status 以 ok 开头计入"
          />
        </Col>
      </Row>

      {error && (
        <Alert
          type="error"
          message={error}
          closable
          onClose={() => setError(null)}
          className="collectors-alert"
        />
      )}

      <section className="collectors-section">
        <div className="collectors-section__heading">
          <span>00</span>
          <div>
            <Title level={3}>官方来源覆盖矩阵</Title>
            <Text type="secondary">不绕过平台权限，只处理授权或公开元数据。</Text>
          </div>
        </div>
        <Card className="collectors-coverage-card p2i-premium-card">
          <div className="collectors-coverage-grid" role="table" aria-label="官方来源覆盖矩阵">
            <div className="collectors-coverage-grid__head" role="row">
              <Text strong>官方来源</Text>
              <Text strong>当前实现</Text>
              <Text strong>状态</Text>
              <Text strong>合规边界</Text>
            </div>
            {OFFICIAL_SOURCE_COVERAGE.map((item) => (
              <div key={item.source} className="collectors-coverage-grid__row" role="row">
                <Text>{item.source}</Text>
                <Text>{item.implementation}</Text>
                <Tag
                  color={
                    item.status === '已实现'
                      ? 'green'
                      : item.status === '部分覆盖'
                        ? 'gold'
                        : 'default'
                  }
                  style={{ width: 'fit-content' }}
                >
                  {item.status}
                </Tag>
                <Text type="secondary">{item.note}</Text>
              </div>
            ))}
          </div>
        </Card>
      </section>

      {pageData?.runs.length ? (
        <Card className="collectors-quickload p2i-premium-card" aria-label="最近批次快捷载入">
          <div className="collectors-quickload__row">
            <div className="collectors-quickload__copy">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <Text className="collectors-quickload__eyebrow" style={{ marginBottom: 0 }}>最近批次</Text>
                {isAuthorizedBatch(pageData.runs[0])
                  ? <Tag color="blue" style={{ fontSize: 11 }}>授权采集 · 可分析</Tag>
                  : <Tag color="default" style={{ fontSize: 11 }}>OSINT · 元数据</Tag>}
              </div>
              <Title level={4} style={{ margin: '4px 0 2px' }}>
                {pageData.runs[0].date} · {pageData.runs[0].itemCount} 条
                {pageData.runs[0].fallbackCount > 0 ? ` · ${pageData.runs[0].fallbackCount} fallback` : ''}
              </Title>
              <Text type="secondary">
                {isAuthorizedBatch(pageData.runs[0])
                  ? '授权采集真实情报，一键送入 4 Agent 主链路'
                  : '脱敏元数据 / 公开源描述，仅展示合规采集流程'}
              </Text>
            </div>
            <Space direction="vertical" style={{ flexShrink: 0 }}>
              <Button
                type="primary"
                size="large"
                icon={<span aria-hidden="true">▶</span>}
                loading={demoLoading}
                onClick={handleLoadDemoAnalysis}
              >
                Demo 可分析样本
              </Button>
              <Button
                size="middle"
                loading={loadingAnalysis}
                onClick={() => handleLoadToAnalysis(pageData.runs[0].date)}
              >
                一键载入到分析
              </Button>
            </Space>
          </div>
        </Card>
      ) : null}

      <section className="collectors-section">
        <div className="collectors-section__heading">
          <span>01</span>
          <div>
            <Title level={3}>授权采集通道</Title>
            <Text type="secondary">用户授权、官方 API、标准 RSS，不登录、不绕过、不抓取非授权空间。</Text>
          </div>
        </div>
        <Row gutter={[16, 16]}>
          {(pageData?.authorized ?? []).map((source) => (
            <Col xs={24} lg={8} key={source.key}>
              <SourceCard source={source} />
            </Col>
          ))}
        </Row>
      </section>

      <section className="collectors-section">
        <div className="collectors-section__heading">
          <span>02</span>
          <div>
            <Title level={3}>公开 OSINT 兜底通道</Title>
            <Text type="secondary">仅使用公开元数据和已脱敏落盘样本，为离线 demo 提供稳定兜底。</Text>
          </div>
        </div>
        <Row gutter={[16, 16]}>
          {(pageData?.publicOsint ?? []).map((source) => (
            <Col xs={24} lg={8} key={source.key}>
              <SourceCard source={source} />
            </Col>
          ))}
        </Row>
      </section>

      <section className="collectors-section">
        <div className="collectors-section__heading">
          <span>03</span>
          <div>
            <Title level={3}>采集批次</Title>
            <Text type="secondary">从 data/samples/collected 读取已脱敏批次，展开后查看条目并可载入现有分析链路。</Text>
          </div>
        </div>
        <Card className="collectors-runs-card p2i-premium-card" loading={loadingPage}>
          {pageData?.runs.length ? (
            <Collapse
              items={runPanels}
              accordion
              onChange={(key) => {
                const date = Array.isArray(key) ? key[0] : key;
                setSelectedDate(date || null);
                if (date) void ensureRunItems(date);
              }}
            />
          ) : (
            <Empty description="暂无采集批次" />
          )}
        </Card>
      </section>
    </div>
  );
}

export default CollectorsPage;
