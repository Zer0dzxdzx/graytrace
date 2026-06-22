import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Alert, Button, Card, Col, Input, Result, Row, Table, Tag, Tooltip, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { AgentStatus, Entity, EntityType, RiskLevel } from '../../../../contracts/generated/types';
import { runAnalysis } from '../../api/analyze';
import { createCase } from '../../api/cases';
import { useAnalysisStore } from '../../store/analysisStore';
import { useGraphStore } from '../../store/graphStore';
import { DESIGN_TOKENS, ENTITY_TYPE_META, RISK_LEVEL_META } from '../../constants/colors';
import {
  AGENT_NAME_LABEL,
  AGENT_OVERVIEW_DESCRIPTION,
  AGENT_STATUS_DISPLAY_LABEL,
  AGENT_STATUS_SIGNAL_COLOR,
  AGENT_ROUTE,
} from '../../constants/agents';
import KpiCard from '../../components/KpiCard';
import ErrorBoundary from '../../components/ErrorBoundary';
import RelationGraph from '../../components/RelationGraph';
import RiskTypeDistribution from '../../components/RiskTypeDistribution';
import LexiconStatusCard from './components/LexiconStatusCard';
import LexiconPendingDrawer from './components/LexiconPendingDrawer';
import StickyNextCTA from '../../components/StickyNextCTA';
import { getFeatureSignal } from '../../utils/featureSignals';
import DEMO_INTEL from '../../constants/demoIntel';
import { buildEvidenceMetrics } from '../Report/reportDisplay';

const { Search } = Input;
const { Text, Title } = Typography;

const RISK_LEVEL_RANK: Record<RiskLevel, number> = { high: 3, medium: 2, low: 1 };

const HERO_FLOW_STEPS = ['输入情报', 'Agent 清洗', '证据绑定', '风险研判'];
const AGENT_PIPELINE_STEPS = ['规则安全层', '词库抽取', '图谱证据绑定', 'LLM 研判报告'];

/* ── Page ── */

function DashboardPage() {
  const lastResult = useAnalysisStore((s) => s.lastResult);
  const error = useAnalysisStore((s) => s.error);
  const selectEntity = useGraphStore((s) => s.selectEntity);
  const setPinnedEntityIds = useGraphStore((s) => s.setPinnedEntityIds);
  const { hash } = useLocation();
  const navigate = useNavigate();
  const [searchText, setSearchText] = useState('');
  const [caseSaving, setCaseSaving] = useState(false);
  const [caseSaveError, setCaseSaveError] = useState<string | null>(null);
  const [lexiconDrawerOpen, setLexiconDrawerOpen] = useState(false);
  const [lexiconRefreshKey, setLexiconRefreshKey] = useState(0);
  const [demoLoading, setDemoLoading] = useState(false);
  const caseSaveInFlightRef = useRef(false);

  /* ---- hash-driven section entity highlighting ---- */
  useEffect(() => {
    const match = hash.match(/^#section-(\d{3})$/);
    if (!match) {
      selectEntity(null);
      setPinnedEntityIds([]);
      return;
    }

    const report = lastResult?.report;
    if (!report) return;

    const sectionIndex = parseInt(match[1], 10) - 1;
    const section = report.sections[sectionIndex];
    if (!section) {
      selectEntity(null);
      setPinnedEntityIds([]);
      return;
    }

    const sectionEvidenceIds = new Set(section.evidenceIds);
    const entities = lastResult?.entities ?? [];
    const matched = entities.filter((e) =>
      e.evidenceIds.some((evId) => sectionEvidenceIds.has(evId)),
    );

    if (matched.length > 0) {
      selectEntity(matched[0].id);
      setPinnedEntityIds(matched.map((e) => e.id));
    } else {
      selectEntity(null);
      setPinnedEntityIds([]);
    }
  }, [hash, lastResult, selectEntity, setPinnedEntityIds]);

  /* ---- data extraction ---- */

  const data = lastResult;
  const safeEntities = useMemo(() => data?.entities ?? [], [data]);
  const safeRelations = useMemo(() => data?.relations ?? [], [data]);
  const safeEvidenceItems = useMemo(() => data?.evidenceItems ?? [], [data]);
  const safeRiskFindings = useMemo(() => data?.riskFindings ?? [], [data]);
  const safeAgentSteps = useMemo(() => data?.agentSteps ?? [], [data]);
  const highRiskFindingCount = safeRiskFindings.filter((r) => r.riskLevel === 'high').length;
  const mediumRiskFindingCount = safeRiskFindings.filter((r) => r.riskLevel === 'medium').length;
  const reportId = data?.report?.id;
  const evidenceMetrics = useMemo(() => {
    if (data?.report) {
      return buildEvidenceMetrics(data.report, safeEvidenceItems);
    }
    return {
      uniqueEvidenceCount: safeEvidenceItems.length,
      evidenceReferenceCount: safeRelations.reduce(
        (sum, relation) => sum + relation.evidenceIds.length,
        0,
      ),
    };
  }, [data?.report, safeEvidenceItems, safeRelations]);

  /* ---- derived data ---- */

  const dedupCount = new Set(safeEntities.map((e) => e.valueMasked)).size;

  const agentSuccessCount = safeAgentSteps.filter((s) => s.status === 'success').length;
  const agentFailedCount = safeAgentSteps.filter((s) => s.status === 'failed').length;

  const entityRiskMap = useMemo(() => {
    const map = new Map<string, RiskLevel>();
    for (const rf of safeRiskFindings) {
      for (const evId of rf.evidenceIds) {
        const cur = map.get(evId);
        if (!cur || RISK_LEVEL_RANK[rf.riskLevel] > RISK_LEVEL_RANK[cur]) {
          map.set(evId, rf.riskLevel);
        }
      }
    }
    return map;
  }, [safeRiskFindings]);

  const getEntityRiskLevel = useCallback((entity: Entity): RiskLevel | null => {
    let highestRiskLevel: RiskLevel | null = null;
    for (const evId of entity.evidenceIds) {
      const rl = entityRiskMap.get(evId);
      if (!rl) continue;
      if (!highestRiskLevel || RISK_LEVEL_RANK[rl] > RISK_LEVEL_RANK[highestRiskLevel]) {
        highestRiskLevel = rl;
      }
    }
    return highestRiskLevel;
  }, [entityRiskMap]);

  const highRiskEntityCount = safeEntities.filter((entity) => getEntityRiskLevel(entity) === 'high').length;

  const entityRelationCount = useMemo(() => {
    const count = new Map<string, number>();
    for (const rel of safeRelations) {
      count.set(rel.sourceEntityId, (count.get(rel.sourceEntityId) ?? 0) + 1);
      count.set(rel.targetEntityId, (count.get(rel.targetEntityId) ?? 0) + 1);
    }
    return count;
  }, [safeRelations]);

  const evidenceSourceCount = useMemo(() => {
    const evidenceSourceMap = new Map(safeEvidenceItems.map((item) => [item.id, item.sourceIntelId]));
    const count = new Map<string, number>();
    for (const entity of safeEntities) {
      const sourceIds = new Set<string>();
      for (const evidenceId of entity.evidenceIds) {
        const sourceId = evidenceSourceMap.get(evidenceId);
        if (sourceId) sourceIds.add(sourceId);
      }
      count.set(entity.id, sourceIds.size);
    }
    return count;
  }, [safeEntities, safeEvidenceItems]);

  const topHighRiskEntities = useMemo(
    () => safeEntities
      .filter((entity) => getEntityRiskLevel(entity) === 'high')
      .sort((a, b) => {
        const relationDelta = (entityRelationCount.get(b.id) ?? 0) - (entityRelationCount.get(a.id) ?? 0);
        if (relationDelta !== 0) return relationDelta;
        return b.confidence - a.confidence;
      })
      .slice(0, 3),
    [safeEntities, entityRelationCount, getEntityRiskLevel],
  );

  const scrollToEntityTable = () => {
    document.getElementById('risk-entity-table')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  };

  const entityTypeFilters = useMemo(
    () => (Object.keys(ENTITY_TYPE_META) as EntityType[]).map((type) => ({
      text: ENTITY_TYPE_META[type].label,
      value: type,
    })),
    [],
  );

  const riskLevelFilters = useMemo(
    () => (Object.keys(RISK_LEVEL_META) as RiskLevel[]).map((level) => ({
      text: RISK_LEVEL_META[level].label,
      value: level,
    })),
    [],
  );

  const formatDuration = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

  const agentOverviewRows = useMemo(() => safeAgentSteps.map((step) => ({
    id: step.id,
    label: AGENT_NAME_LABEL[step.agentName],
    description: AGENT_OVERVIEW_DESCRIPTION[step.agentName],
    status: AGENT_STATUS_DISPLAY_LABEL[step.status as AgentStatus],
    color: AGENT_STATUS_SIGNAL_COLOR[step.status as AgentStatus],
    durationMs: step.durationMs,
  })), [safeAgentSteps]);

  /* ---- search filter ---- */

  const filteredEntities = useMemo(() => {
    if (!searchText.trim()) return safeEntities;
    const q = searchText.toLowerCase();
    return safeEntities.filter((e) => e.valueMasked.toLowerCase().includes(q));
  }, [safeEntities, searchText]);

  async function handleSaveCase() {
    if (!data || caseSaveInFlightRef.current) return;
    caseSaveInFlightRef.current = true;
    setCaseSaving(true);
    setCaseSaveError(null);
    try {
      const saved = await createCase(`分析案件 ${new Date().toLocaleString('zh-CN')}`, data);
      navigate(`/review/${saved.id}`);
    } catch (err: unknown) {
      setCaseSaveError(err instanceof Error ? err.message : '案件保存失败');
    } finally {
      caseSaveInFlightRef.current = false;
      setCaseSaving(false);
    }
  }

  async function handleLoadDemoAnalysis() {
    setDemoLoading(true);
    try {
      const result = await runAnalysis(DEMO_INTEL);
      useAnalysisStore.getState().setResult(DEMO_INTEL, result);
      navigate('/clean');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Demo 分析失败';
      useAnalysisStore.getState().setError(message);
    } finally {
      setDemoLoading(false);
    }
  }

  /* ---- status derivation ---- */
  const agentPassPct = safeAgentSteps.length > 0 ? agentSuccessCount / safeAgentSteps.length : 0;

  const entityColumns: ColumnsType<Entity> = [
    {
      title: '实体名称',
      dataIndex: 'valueMasked',
      ellipsis: true,
      render: (_: unknown, record: Entity) => {
        const meta = ENTITY_TYPE_META[record.type];
        return (
          <span style={{ fontFamily: "'SF Mono', 'Fira Code', 'Cascadia Code', monospace", fontSize: 12 }}>
            <span style={{ marginRight: 6 }}>{meta?.icon ?? '\u{1F4C4}'}</span>
            {record.valueMasked}
          </span>
        );
      },
    },
    {
      title: '类型',
      dataIndex: 'type',
      width: 110,
      filters: entityTypeFilters,
      onFilter: (value, record) => record.type === value,
      render: (type: EntityType) => {
        const meta = ENTITY_TYPE_META[type];
        return <Tag color={meta?.color ?? 'default'}>{meta?.label ?? type}</Tag>;
      },
    },
    {
      title: '标识特征',
      width: 130,
      render: (_: unknown, record: Entity) => {
        const signal = getFeatureSignal(record);
        if (!signal) return <span style={{ color: 'var(--color-text-muted)' }}>-</span>;
        return (
          <Tooltip title={signal.description} trigger={['hover', 'focus']}>
            <Tag
              aria-label={`标识特征：${signal.label}，${signal.description}`}
              color={signal.color}
              style={{ cursor: 'help' }}
              tabIndex={0}
            >
              {signal.label}
            </Tag>
          </Tooltip>
        );
      },
    },
    {
      title: '风险等级',
      width: 110,
      filters: riskLevelFilters,
      onFilter: (value, record) => getEntityRiskLevel(record) === value,
      render: (_: unknown, record: Entity) => {
        const riskLevel = getEntityRiskLevel(record);
        if (!riskLevel) return <span style={{ color: 'var(--color-text-muted)' }}>-</span>;
        const meta = RISK_LEVEL_META[riskLevel];
        return (
          <span style={{ padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 500, color: meta.color, background: meta.bg }}>
            {meta.label}
          </span>
        );
      },
    },
    {
      title: '关联数',
      width: 90,
      sorter: (a, b) => (entityRelationCount.get(a.id) ?? 0) - (entityRelationCount.get(b.id) ?? 0),
      render: (_: unknown, record: Entity) => entityRelationCount.get(record.id) ?? 0,
    },
    {
      title: '证据来源数',
      width: 110,
      render: (_: unknown, record: Entity) => evidenceSourceCount.get(record.id) ?? 0,
    },
    {
      title: '置信度',
      width: 130,
      sorter: (a, b) => a.confidence - b.confidence,
      render: (_: unknown, record: Entity) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ width: 48, height: 4, borderRadius: 2, background: '#f1f5f9', overflow: 'hidden' }}>
            <div
              style={{
                width: `${Math.round(record.confidence * 100)}%`,
                height: '100%',
                borderRadius: 2,
                background: record.confidence >= 0.8
                  ? DESIGN_TOKENS.chart.success
                  : record.confidence >= 0.5
                    ? DESIGN_TOKENS.chart.warning
                    : DESIGN_TOKENS.chart.danger,
              }}
            />
          </div>
          <span style={{ fontSize: 11, color: 'var(--color-text-secondary)' }}>{Math.round(record.confidence * 100)}%</span>
        </div>
      ),
    },
    {
      title: '操作',
      width: 80,
      render: (_: unknown, record: Entity) => (
        <Button type="link" size="small" onClick={() => selectEntity(record.id)} style={{ padding: 0 }}>
          详情 →
        </Button>
      ),
    },
  ];

  /* ---- empty / error states ---- */

  if (!data) {
    return (
      <div className="import-stage">
        <section
          className="import-hero"
          style={{
            background:
              'radial-gradient(circle at 14% 18%, rgba(225,29,72,0.18), transparent 30%),' +
              'radial-gradient(circle at 84% 24%, rgba(244,63,94,0.16), transparent 28%),' +
              'linear-gradient(135deg, rgba(255,255,255,0.94), rgba(255,241,242,0.84))',
            border: '1px solid rgba(225,29,72,0.1)',
          }}
        >
          <div className="import-hero__content">
            <Tag
              className="import-hero__eyebrow"
              style={{
                border: '1px solid rgba(225,29,72,0.18)',
                background: 'rgba(225,29,72,0.08)',
                color: '#be123c',
              }}
            >
              第四步 · 风险研判
            </Tag>
            <Title level={1} className="import-hero__title">
              AI 风险实体分析中心
            </Title>
            <p className="import-hero__subtitle">
              实时分析多源数据中的风险实体、诈骗行为与异常关联关系
            </p>
            <div className="import-hero__flow" aria-label="情报分析链路">
              {HERO_FLOW_STEPS.map((step) => (
                <span
                  key={step}
                  style={
                    step === '风险研判'
                      ? {
                          background: 'rgba(225,29,72,0.14)',
                          border: '1px solid rgba(225,29,72,0.34)',
                          color: '#be123c',
                          boxShadow: '0 10px 28px rgba(225,29,72,0.18)',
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
            <span
              className="import-hero__orb"
              style={{
                position: 'absolute',
                top: 22,
                right: 56,
                width: 130,
                height: 130,
                borderRadius: '50%',
                filter: 'blur(18px)',
                opacity: 0.65,
                background: '#e11d48',
              }}
            />
            <span
              className="import-hero__orb"
              style={{
                position: 'absolute',
                top: 78,
                right: 132,
                width: 130,
                height: 130,
                borderRadius: '50%',
                filter: 'blur(18px)',
                opacity: 0.65,
                background: '#f43f5e',
              }}
            />
            <div className="import-hero__metric">
              <strong>-</strong>
              <span>实体总数</span>
            </div>
            <div className="import-hero__metric">
              <strong>-</strong>
              <span>风险发现</span>
            </div>
          </div>
        </section>

        {error ? (
          <Card className="import-ingest-card p2i-premium-card">
            <Result status="error" title="分析失败" subTitle={error}
              extra={<Link to="/import"><Button>返回导入页</Button></Link>} />
          </Card>
        ) : (
          <Card className="import-ingest-card p2i-premium-card">
            <Alert
              type="info"
              message="暂无分析数据"
              description="可以先载入内置 Demo 数据快速查看看板效果，也可以前往导入页提交自己的情报。"
              showIcon
            />
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 16 }}>
              <Button type="primary" onClick={handleLoadDemoAnalysis} loading={demoLoading}>
                载入 Demo 数据
              </Button>
              <Link to="/import">
                <Button>前往导入页</Button>
              </Link>
            </div>
          </Card>
        )}

        <Card className="import-ingest-card p2i-premium-card">
          <div className="import-panel-heading">
            <span style={{ background: 'rgba(225,29,72,0.1)', color: '#be123c' }}>词</span>
            <div>
              <Title level={4} style={{ margin: 0 }}>词库审核</Title>
              <Text type="secondary">不依赖本次分析数据，可直接处理 Agent 已发现的候选黑话。</Text>
            </div>
          </div>
          <div style={{ maxWidth: 360 }}>
            <LexiconStatusCard
              onOpenDrawer={() => setLexiconDrawerOpen(true)}
              refreshKey={lexiconRefreshKey}
            />
          </div>
        </Card>

        <LexiconPendingDrawer
          open={lexiconDrawerOpen}
          onClose={() => setLexiconDrawerOpen(false)}
          onReviewed={() => setLexiconRefreshKey((key) => key + 1)}
        />
      </div>
    );
  }

  /* ---- render ---- */

  return (
    <div className="import-stage">
      {/* ===== Hero ===== */}
      <section
        className="import-hero"
        style={{
          background:
            'radial-gradient(circle at 14% 18%, rgba(225,29,72,0.18), transparent 30%),' +
            'radial-gradient(circle at 84% 24%, rgba(244,63,94,0.16), transparent 28%),' +
            'linear-gradient(135deg, rgba(255,255,255,0.94), rgba(255,241,242,0.84))',
          border: '1px solid rgba(225,29,72,0.1)',
        }}
      >
        <div className="import-hero__content">
          <Tag
            className="import-hero__eyebrow"
            style={{
              border: '1px solid rgba(225,29,72,0.18)',
              background: 'rgba(225,29,72,0.08)',
              color: '#be123c',
            }}
          >
            第四步 · 风险研判
          </Tag>
          <Title level={1} className="import-hero__title">
            AI 风险实体分析中心
          </Title>
          <p className="import-hero__subtitle">
            实时分析多源数据中的风险实体、诈骗行为与异常关联关系
          </p>
          <div className="import-hero__flow" aria-label="情报分析链路">
            {HERO_FLOW_STEPS.map((step) => (
              <span
                key={step}
                style={
                  step === '风险研判'
                    ? {
                        background: 'rgba(225,29,72,0.14)',
                        border: '1px solid rgba(225,29,72,0.34)',
                        color: '#be123c',
                        boxShadow: '0 10px 28px rgba(225,29,72,0.18)',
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
          <span
            className="import-hero__orb"
            style={{
              position: 'absolute',
              top: 22,
              right: 56,
              width: 130,
              height: 130,
              borderRadius: '50%',
              filter: 'blur(18px)',
              opacity: 0.65,
              background: '#e11d48',
            }}
          />
          <span
            className="import-hero__orb"
            style={{
              position: 'absolute',
              top: 78,
              right: 132,
              width: 130,
              height: 130,
              borderRadius: '50%',
              filter: 'blur(18px)',
              opacity: 0.65,
              background: '#f43f5e',
            }}
          />
          <div className="import-hero__metric">
            <strong>{safeEntities.length}</strong>
            <span>实体总数</span>
          </div>
          <div className="import-hero__metric">
            <strong>{highRiskFindingCount}</strong>
            <span>高危发现</span>
          </div>
        </div>
      </section>

      {/* ===== Card 01: 关键指标 ===== */}
      <Card className="import-ingest-card p2i-premium-card">
        <div className="import-panel-heading">
          <span style={{ background: 'rgba(225,29,72,0.1)', color: '#be123c' }}>01</span>
          <div>
            <Title level={4} style={{ margin: 0 }}>关键指标</Title>
            <Text type="secondary">实体、风险、Agent 执行概览，一页总览分析全貌。</Text>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 0 180px' }}>
            <KpiCard title="实体总数" value={safeEntities.length} subtitle={`去重后: ${dedupCount}`} />
          </div>
          <div style={{ flex: '1 0 180px' }}>
            <KpiCard title="风险发现" value={safeRiskFindings.length} subtitle={`${highRiskFindingCount} 高危 / ${mediumRiskFindingCount} 中危`} />
          </div>
          <div style={{ flex: '1 0 180px' }}>
            <KpiCard title="Agent 执行" value={safeAgentSteps.length} subtitle={safeAgentSteps.length > 0 ? `${agentSuccessCount} 执行完成` : '无步骤'} />
          </div>
          <div style={{ flex: '1 0 180px' }}>
            <KpiCard title="高危实体" value={highRiskEntityCount} subtitle="按证据关联实体计" variant="warning" />
          </div>
          <div style={{ flex: '1 0 180px' }}>
            <LexiconStatusCard
              onOpenDrawer={() => setLexiconDrawerOpen(true)}
              refreshKey={lexiconRefreshKey}
            />
          </div>
        </div>
      </Card>

      <Card
        className="import-ingest-card p2i-premium-card"
        style={{
          borderLeft: '4px solid #2563eb',
          background: 'linear-gradient(135deg, rgba(37,99,235,0.04), rgba(255,255,255,1) 40%)',
        }}
      >
        <div className="import-panel-heading" style={{ alignItems: 'flex-start' }}>
          <span style={{ background: 'rgba(37,99,235,0.1)', color: '#1d4ed8' }}>判</span>
          <div>
            <Title level={4} style={{ margin: 0 }}>研判路径</Title>
            <Text type="secondary">从高危实体、证据链到处置闭环，快速确认风险研判是否可落地。</Text>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 240px' }}>
            <div className="insight-panel">
              <div className="insight-panel__title">高危实体核查</div>
              <Text>
                当前识别出 <Text strong>{highRiskEntityCount}</Text> 个高危实体，优先核查表格里的账号、群组和链接。
              </Text>
            </div>
          </div>
          <div style={{ flex: '1 1 240px' }}>
            <div className="insight-panel">
              <div className="insight-panel__title">证据链回溯</div>
              <Text>
                图谱绑定 <Text strong>{safeRelations.length}</Text> 条关系，
                唯一证据数 <Text strong>{evidenceMetrics.uniqueEvidenceCount}</Text>，
                证据引用次数 <Text strong>{evidenceMetrics.evidenceReferenceCount}</Text>，可回溯每个结论来源。
              </Text>
            </div>
          </div>
          <div style={{ flex: '1 1 240px' }}>
            <div className="insight-panel">
              <div className="insight-panel__title">处置闭环</div>
              <Text>
                生成报告沉淀对抗方案，保存案件进入人工复核，形成可留痕的研判流程。
              </Text>
            </div>
          </div>
        </div>
      </Card>

      <Card
        className="import-ingest-card p2i-premium-card"
        aria-label="下一步处置"
        style={{
          borderLeft: '4px solid #0f6f86',
          background: 'linear-gradient(135deg, rgba(15,111,134,0.045), rgba(255,255,255,1) 42%)',
        }}
      >
        <div className="import-panel-heading" style={{ alignItems: 'flex-start' }}>
          <span style={{ background: 'rgba(15,111,134,0.1)', color: '#0f6f86' }}>行</span>
          <div>
            <Title level={4} style={{ margin: 0 }}>下一步处置</Title>
            <Text type="secondary">把当前分析结果转成可复核、可导出的案件闭环。</Text>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
          {[
            { title: '查看高危实体', copy: `${highRiskEntityCount} 个高危对象优先核查` },
            { title: '保存案件', copy: '固化当前分析快照' },
            { title: '进入复核', copy: '人工通过、驳回并留痕' },
            { title: '导出报告', copy: data.report ? '生成研判与处置材料' : '分析完成后生成材料' },
          ].map((step, index) => (
            <div
              key={step.title}
              style={{
                padding: '14px 16px',
                borderRadius: 8,
                border: '1px solid rgba(15,111,134,0.14)',
                background: '#ffffff',
                minHeight: 94,
              }}
            >
              <Text type="secondary" style={{ fontSize: 12 }}>0{index + 1}</Text>
              <div style={{ marginTop: 6 }}>
                <Text strong>{step.title}</Text>
              </div>
              <Text type="secondary" style={{ display: 'block', marginTop: 6, fontSize: 12, lineHeight: 1.5 }}>
                {step.copy}
              </Text>
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 18 }}>
          <Button
            type="primary"
            onClick={handleSaveCase}
            disabled={!data}
            loading={caseSaving}
          >
            保存为案件
          </Button>
          {reportId ? (
            <Button onClick={() => navigate(`/report/${reportId}`)}>查看报告</Button>
          ) : (
            <Button onClick={() => navigate('/import')}>上传更多情报</Button>
          )}
        </div>
        {caseSaveError ? <Alert type="error" message={caseSaveError} showIcon style={{ marginTop: 12 }} /> : null}
      </Card>

      {/* ===== Card 02: 高危实体核查 ===== */}
      <Card className="import-ingest-card p2i-premium-card">
        <div className="import-panel-heading">
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
            <span style={{
              display: 'inline-flex',
              width: 34,
              height: 34,
              alignItems: 'center',
              justifyContent: 'center',
              flex: '0 0 auto',
              borderRadius: 12,
              background: 'rgba(225,29,72,0.1)',
              color: '#be123c',
              fontSize: 12,
              fontWeight: 800,
            }}>02</span>
            <div>
              <Title level={4} style={{ margin: 0 }}>优先核查对象</Title>
              <Text type="secondary">先看最影响处置判断的对象，完整实体表放在图谱和案件操作之后。</Text>
            </div>
          </div>
        </div>
        <div className="dashboard-entity-brief" aria-label="高危实体摘要">
          <div className="dashboard-entity-brief__header">
            <div>
              <Title level={5} style={{ margin: 0 }}>高危实体 Top 3</Title>
              <Text type="secondary">先核查最可能影响处置判断的对象，再进入完整表格筛选。</Text>
            </div>
            <Button onClick={scrollToEntityTable}>查看完整实体表</Button>
          </div>
          {topHighRiskEntities.length > 0 ? (
            <div className="dashboard-entity-brief__list">
              {topHighRiskEntities.map((entity, index) => {
                const typeMeta = ENTITY_TYPE_META[entity.type];
                return (
                  <div key={entity.id} className="dashboard-entity-brief__item">
                    <span className="dashboard-entity-brief__rank">{index + 1}</span>
                    <div className="dashboard-entity-brief__main">
                      <Text strong className="dashboard-entity-brief__value">{entity.valueMasked}</Text>
                      <div className="dashboard-entity-brief__meta">
                        <Tag color={typeMeta?.color ?? 'default'} style={{ margin: 0 }}>
                          {typeMeta?.label ?? entity.type}
                        </Tag>
                        <span>{entity.evidenceIds.length} 条证据</span>
                        <span>{Math.round(entity.confidence * 100)}% 置信度</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="dashboard-entity-brief__empty">暂无高危实体，完整列表仍可继续筛选核查。</div>
          )}
        </div>
      </Card>

      {/* ===== Card 03: 风险深度分析 ===== */}
      <Card className="import-ingest-card p2i-premium-card">
        <div className="import-panel-heading">
          <span style={{ background: 'rgba(225,29,72,0.1)', color: '#be123c' }}>03</span>
          <div>
            <Title level={4} style={{ margin: 0 }}>风险深度分析</Title>
            <Text type="secondary">风险类型分布与 Agent 执行通过率，辅助定位分析瓶颈。</Text>
          </div>
        </div>
        <Row gutter={[20, 20]}>
          {/* Left: Risk Type Distribution */}
          <Col xs={24} lg={12}>
            <div className="insight-panel">
              <div className="insight-panel__title">风险类型分布</div>
              <RiskTypeDistribution riskFindings={safeRiskFindings} />
            </div>
          </Col>
          {/* Right: Agent Execution Overview */}
          <Col xs={24} lg={12}>
            <div className="insight-panel">
              <div className="insight-panel__title">Agent 执行概览</div>
              <div className="agent-overview">
                <div
                  style={{
                    padding: '12px 14px',
                    marginBottom: 14,
                    borderRadius: 14,
                    background: 'rgba(15, 23, 42, 0.03)',
                    border: '1px solid rgba(15, 23, 42, 0.07)',
                  }}
                >
                  <Text strong style={{ display: 'block', marginBottom: 8 }}>
                    混合式 Agent pipeline
                  </Text>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {AGENT_PIPELINE_STEPS.map((step) => (
                      <Tag key={step} color="blue" style={{ margin: 0 }}>
                        {step}
                      </Tag>
                    ))}
                  </div>
                </div>
                <div className="agent-overview-kpi">
                  <div className="agent-overview-kpi__ring">
                    <svg width="72" height="72" viewBox="0 0 72 72">
                      <circle cx="36" cy="36" r="30" fill="none" stroke="#eef1f5" strokeWidth="6" />
                      <circle
                        cx="36" cy="36" r="30"
                        fill="none"
                        stroke={agentPassPct >= 0.9 ? '#0f6f86' : agentPassPct >= 0.5 ? '#f59e0b' : '#ef4444'}
                        strokeWidth="6"
                        strokeLinecap="round"
                        strokeDasharray={`${Math.round(agentPassPct * 188.5)} 188.5`}
                        transform="rotate(-90 36 36)"
                      />
                    </svg>
                    <div className="agent-overview-kpi__ring-value">
                      <strong>{Math.round(agentPassPct * 100)}%</strong>
                    </div>
                  </div>
                  <div className="agent-overview-kpi__stat">
                    <span className="agent-overview-kpi__stat-num" style={{ color: '#0f6f86' }}>{agentSuccessCount}</span>
                    <span className="agent-overview-kpi__stat-label">通过</span>
                  </div>
                  <div className="agent-overview-kpi__stat">
                    <span className="agent-overview-kpi__stat-num" style={{ color: agentFailedCount > 0 ? '#ef4444' : '#94a3b8' }}>{agentFailedCount}</span>
                    <span className="agent-overview-kpi__stat-label">失败</span>
                  </div>
                </div>
                <div className="agent-overview-list">
                  {agentOverviewRows.length > 0 ? agentOverviewRows.map((item) => {
                    const agentName = safeAgentSteps.find((s) => s.id === item.id)?.agentName;
                    const route = agentName ? AGENT_ROUTE[agentName] : undefined;
                    const row = (
                      <div
                        key={item.id}
                        className={`agent-overview-row${route ? ' agent-overview-row--link' : ''}`}
                      >
                        <span className="agent-overview-row__dot" style={{ background: item.color }} />
                        <span className="agent-overview-row__content">
                          <span className="agent-overview-row__label">{item.label}</span>
                          <span className="agent-overview-row__description">{item.description}</span>
                        </span>
                        <span className="agent-overview-row__status">{item.status}</span>
                        <span className="agent-overview-row__duration">{formatDuration(item.durationMs)}</span>
                      </div>
                    );
                    return route ? (
                      <Link to={route} key={item.id} style={{ textDecoration: 'none', color: 'inherit' }}>
                        {row}
                      </Link>
                    ) : (
                      <span key={item.id}>{row}</span>
                    );
                  }) : (
                    <span className="agent-overview-empty">暂无 Agent 执行记录</span>
                  )}
                </div>
              </div>
            </div>
          </Col>
        </Row>
      </Card>

      {/* ===== Card 04: 关系图谱 ===== */}
      <Card className="import-ingest-card p2i-premium-card">
        <div className="import-panel-heading">
          <span style={{ background: 'rgba(225,29,72,0.1)', color: '#be123c' }}>04</span>
          <div>
            <Title level={4} style={{ margin: 0 }}>关系图谱</Title>
            <Text type="secondary">实体-关系可视化网络，支持拖拽、缩放、点击聚焦实体详情。</Text>
          </div>
        </div>
        <ErrorBoundary fallbackTitle="关系图谱渲染失败">
          <RelationGraph
            entities={safeEntities}
            relations={safeRelations}
            evidenceItems={safeEvidenceItems}
            reportId={reportId}
          />
        </ErrorBoundary>
      </Card>

      {/* ===== Card 05: 风险实体分析表 ===== */}
      <Card className="import-ingest-card p2i-premium-card">
        <div className="import-panel-heading" style={{ justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
            <span style={{
              display: 'inline-flex',
              width: 34,
              height: 34,
              alignItems: 'center',
              justifyContent: 'center',
              flex: '0 0 auto',
              borderRadius: 12,
              background: 'rgba(225,29,72,0.1)',
              color: '#be123c',
              fontSize: 12,
              fontWeight: 800,
            }}>05</span>
            <div>
              <Title level={4} style={{ margin: 0 }}>风险实体分析表</Title>
              <Text type="secondary">可搜索、筛选、排序的实体列表，点击详情定位到关系图谱。</Text>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
            <Search
              placeholder="搜索实体..."
              allowClear
              style={{ width: 200 }}
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              onSearch={setSearchText}
            />
            <span style={{ color: 'var(--color-text-muted)', fontSize: 13 }}>共 {filteredEntities.length} 条</span>
          </div>
        </div>
        <div id="risk-entity-table" className="dashboard-entity-table-anchor">
          <Table<Entity>
            dataSource={filteredEntities}
            rowKey="id"
            size="middle"
            pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (total) => `共 ${total} 条` }}
            scroll={{ x: 1040, y: 400 }}
            columns={entityColumns}
          />
        </div>
      </Card>

      {/* ===== Action Bar ===== */}
      <div
        className="import-actions import-actions--primary"
        aria-label="看板操作"
        style={{
          background:
            'linear-gradient(135deg, rgba(239,246,255,0.92), rgba(255,255,255,0.88)),' +
            'radial-gradient(circle at 0% 0%, rgba(29,78,216,0.10), transparent 34%)',
          border: '1px solid rgba(29,78,216,0.12)',
        }}
      >
        <div
          className="import-actions__buttons"
          style={{
            gridTemplateColumns: 'minmax(132px, 1fr) minmax(140px, 1fr) minmax(172px, 1fr)',
          }}
        >
          <Link
            to="/link"
            className="import-completion-rail__button"
            style={{
              background: '#ea580c',
              boxShadow: '0 14px 30px rgba(234,88,12,0.28)',
              textAlign: 'center',
            }}
          >
            上一步：证据绑定
          </Link>
          <Button
            className="import-actions__secondary"
            aria-label="底部保存为案件"
            onClick={handleSaveCase}
            disabled={!data}
            loading={caseSaving}
          >
            保存为案件
          </Button>
          {data.report ? (
            <Link
              to={`/report/${data.report.id}`}
              className="import-actions__secondary-link"
              style={{
                border: '1px solid rgba(109,40,217,0.22)',
                color: '#6d28d9',
                fontWeight: 800,
              }}
            >
              查看对抗方案
            </Link>
          ) : (
            <Link
              to="/import"
              className="import-actions__secondary-link"
              style={{
                border: '1px solid rgba(29,78,216,0.22)',
                color: '#1d4ed8',
                fontWeight: 800,
              }}
            >
              上传更多情报
            </Link>
          )}
        </div>
      </div>

      <LexiconPendingDrawer
        open={lexiconDrawerOpen}
        onClose={() => setLexiconDrawerOpen(false)}
        onReviewed={() => setLexiconRefreshKey((key) => key + 1)}
      />
      {data?.report ? (
        <StickyNextCTA to={`/report/${data.report.id}`} label="查看报告" color="#be123c" prevTo="/link" prevLabel="证据绑定" />
      ) : (
        <StickyNextCTA to="/import" label="上传更多情报" color="#be123c" prevTo="/link" prevLabel="证据绑定" />
      )}
    </div>
  );
}

export default DashboardPage;
