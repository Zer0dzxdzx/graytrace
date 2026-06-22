import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Alert, Button, Card, Collapse, Empty, Radio, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type {
  Entity,
  EvidenceType,
  EvidenceItem,
  Relation,
  RiskLevel,
  RiskFinding,
  RiskType,
} from '../../../../contracts/generated/types';
import {
  CaseApiError,
  getCase,
  listCases,
  createCase,
  updateReviewDecisions,
  type AnalysisCase,
  type CaseListItem,
  type CaseStatus,
  type ReviewDecision,
} from '../../api/cases';
import { runAnalysis, type AnalysisRunResult } from '../../api/analyze';
import DEMO_INTEL from '../../constants/demoIntel';
import { useAnalysisStore } from '../../store/analysisStore';
import { ENTITY_TYPE_LABELS, RELATION_LABELS } from '../../components/RelationGraph/graphConfig';
import { RISK_LEVEL_META, RISK_TYPE_META } from '../../constants/colors';

const { Text, Title } = Typography;

const DECISION_LABELS: Record<ReviewDecision['decision'], string> = {
  approved: '已通过',
  rejected: '已驳回',
  corrected: '已修正',
};

const CASE_STATUS_LABELS: Record<CaseStatus, string> = {
  new: '新建案件',
  in_review: '复核中',
  closed: '已关闭',
};

const EVIDENCE_TYPE_LABELS: Record<EvidenceType, string> = {
  source_quote: '原文摘录',
  derived: '派生证据',
};

function enumLabel<T extends string>(labels: Record<T, string>, value: string): string {
  return labels[value as T] ?? value;
}

function confidencePercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function riskLevelColor(level?: RiskLevel): string {
  if (level === 'high') return 'red';
  if (level === 'medium') return 'orange';
  return 'default';
}

function caseStatusLabel(status: string): string {
  return enumLabel(CASE_STATUS_LABELS, status);
}

// 模块级常量:列定义不依赖组件状态,提到组件外避免每次渲染重建数组。
const CASE_LIST_COLUMNS: ColumnsType<CaseListItem> = [
  {
    title: '案件',
    dataIndex: 'title',
    render: (value: string, record) => (
      <Space direction="vertical" size={2}>
        <Text strong>{value}</Text>
        <Text type="secondary" style={{ fontSize: 12 }}>
          更新于 {new Date(record.updatedAt).toLocaleString('zh-CN')}
        </Text>
      </Space>
    ),
  },
  {
    title: '状态',
    dataIndex: 'status',
    width: 110,
    render: (value: CaseStatus) => <Tag>{caseStatusLabel(value)}</Tag>,
  },
  { title: '实体', dataIndex: 'entityCount', width: 90 },
  { title: '风险', dataIndex: 'riskCount', width: 90 },
  { title: '复核记录', dataIndex: 'reviewDecisionCount', width: 110 },
  {
    title: '操作',
    width: 120,
    render: (_value, record) => (
      <Link to={`/review/${record.id}`} aria-label={`进入复核 ${record.title}`}>
        进入复核
      </Link>
    ),
  },
];

function decisionLabel(decision: string): string {
  return enumLabel(DECISION_LABELS, decision);
}

function entityTypeLabel(type: string): string {
  return enumLabel(ENTITY_TYPE_LABELS, type);
}

function relationTypeLabel(type: string): string {
  return enumLabel(RELATION_LABELS, type);
}

function evidenceTypeLabel(type: string): string {
  return enumLabel(EVIDENCE_TYPE_LABELS, type);
}

function riskTypeLabel(type: string): string {
  return RISK_TYPE_META[type as RiskType]?.label ?? type;
}

function riskLevelLabel(level: string): string {
  return RISK_LEVEL_META[level as RiskLevel]?.label ?? level;
}

const RISK_LEVEL_PRIORITY: Record<RiskLevel, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

const REVIEW_PREVIEW_CAPABILITIES = [
  { label: '通过', description: '确认有效结论' },
  { label: '驳回', description: '标记误报或证据不足' },
  { label: '复核留痕', description: '保存人工判断记录' },
];

type CaseStatusFilter = CaseStatus | 'all';

function ReviewPage() {
  const { caseId } = useParams<{ caseId: string }>();
  const navigate = useNavigate();
  const lastResult = useAnalysisStore((state) => state.lastResult);
  const [caseData, setCaseData] = useState<AnalysisCase | null>(null);
  const [caseList, setCaseList] = useState<CaseListItem[]>([]);
  const [caseListLoading, setCaseListLoading] = useState(false);
  const [caseListError, setCaseListError] = useState<string | null>(null);
  const [caseStatusFilter, setCaseStatusFilter] = useState<CaseStatusFilter>('all');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadStatusCode, setLoadStatusCode] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [savingTarget, setSavingTarget] = useState<string | null>(null);
  const [demoLoading, setDemoLoading] = useState(false);
  const [caseEntrypointsOpen, setCaseEntrypointsOpen] = useState(false);
  const [secondaryEntrypointsOpen, setSecondaryEntrypointsOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<ReviewDecision['decision'] | 'all' | 'pending'>('all');

  const hasLatestSnapshot = Boolean(lastResult);
  const previewDescription = hasLatestSnapshot
    ? '当前浏览器已有最近分析结果，可保存为案件并直接进入复核工作台。'
    : '无最近分析时，默认展示内置 Demo 的复核工作台入口。';
  const entitiesCount = lastResult?.entities?.length ?? 0;
  const risksCount = lastResult?.riskFindings?.length ?? 0;
  const relationsCount = lastResult?.relations?.length ?? 0;

  useEffect(() => {
    let active = true;
    if (!caseId) {
      setCaseData(null);
      setLoadError(null);
      setLoadStatusCode(null);
      setSaveError(null);
      setSaveSuccess(null);
      setCaseListError(null);
      setCaseList([]);
      setCaseListLoading(true);
      listCases()
        .then((page) => {
          if (active) setCaseList(page.items);
        })
        .catch((err: unknown) => {
          if (active) {
            setCaseList([]);
            setCaseListError(err instanceof Error ? err.message : '案件列表加载失败');
          }
        })
        .finally(() => {
          if (active) setCaseListLoading(false);
        });
      return () => {
        active = false;
      };
    }

    setLoadError(null);
    setLoadStatusCode(null);
    setSaveError(null);
    setSaveSuccess(null);
    setCaseData(null);
    getCase(caseId)
      .then((data) => {
        if (active) setCaseData(data);
      })
      .catch((err: unknown) => {
        if (active) {
          if (err instanceof CaseApiError) setLoadStatusCode(err.status);
          setLoadError(err instanceof Error ? err.message : '案件加载失败');
        }
      });

    return () => {
      active = false;
    };
  }, [caseId]);

  const filteredCaseList = useMemo(() => {
    if (caseStatusFilter === 'all') return caseList;
    return caseList.filter((item) => item.status === caseStatusFilter);
  }, [caseList, caseStatusFilter]);

  const caseListSummary = useMemo(() => {
    const summary = { total: caseList.length, newCount: 0, inReviewCount: 0, closedCount: 0 };
    for (const item of caseList) {
      if (item.status === 'new') summary.newCount += 1;
      else if (item.status === 'in_review') summary.inReviewCount += 1;
      else if (item.status === 'closed') summary.closedCount += 1;
    }
    return summary;
  }, [caseList]);

  const decisions = useMemo(() => caseData?.reviewDecisions ?? [], [caseData]);
  const decisionByTarget = useMemo(
    () => new Map(decisions.map((item) => [`${item.targetType}:${item.targetId}`, item])),
    [decisions],
  );

  const reviewSummary = useMemo(() => {
    const ents = caseData?.analysisSnapshot?.entities ?? [];
    const r = caseData?.analysisSnapshot?.riskFindings ?? [];
    const rels = caseData?.analysisSnapshot?.relations ?? [];
    let approved = 0;
    let rejected = 0;
    let pending = 0;
    const tally = (targetType: string, ids: string[]) => {
      for (const id of ids) {
        const d = decisionByTarget.get(`${targetType}:${id}`);
        if (d?.decision === 'approved') approved++;
        else if (d?.decision === 'rejected') rejected++;
        else pending++;
      }
    };
    tally('entity', ents.map((e) => e.id));
    tally('risk', r.map((r) => r.id));
    tally('relation', rels.map((r) => r.id));
    return { approved, rejected, pending };
  }, [caseData, decisionByTarget]);

  function matchesStatusFilter(targetType: ReviewDecision['targetType'], targetId: string): boolean {
    if (statusFilter === 'all') return true;
    const d = decisionByTarget.get(`${targetType}:${targetId}`);
    if (statusFilter === 'pending') return !d;
    return d?.decision === statusFilter;
  }

  async function decide(
    targetType: ReviewDecision['targetType'],
    targetId: string,
    decision: ReviewDecision['decision'],
    targetLabel: string,
  ) {
    if (!caseId || !caseData || savingTarget) return;
    const key = `${targetType}:${targetId}`;
    setSavingTarget(key);
    setSaveError(null);
    setSaveSuccess(null);
    try {
      const next = [
        ...decisions.filter(
          (item) => !(item.targetType === targetType && item.targetId === targetId),
        ),
        { targetType, targetId, decision, note: '' },
      ];
      setCaseData(await updateReviewDecisions(caseId, next));
      setSaveSuccess(`已保存复核决策：${targetLabel} ${decisionLabel(decision)}`);
    } catch (err: unknown) {
      setSaveSuccess(null);
      setSaveError(err instanceof Error ? err.message : '复核决策保存失败');
    } finally {
      setSavingTarget(null);
    }
  }

  async function handleLoadDemoCase() {
    setDemoLoading(true);
    setLoadError(null);
    setLoadStatusCode(null);
    try {
      const result = await runAnalysis(DEMO_INTEL);
      const saved = await createCase(`Demo 案例 ${new Date().toLocaleString('zh-CN')}`, result);
      navigate(`/review/${saved.id}`);
    } catch (err: unknown) {
      if (err instanceof CaseApiError) setLoadStatusCode(err.status);
      setLoadError(err instanceof Error ? err.message : 'Demo 案例加载失败');
    } finally {
      setDemoLoading(false);
    }
  }

  async function handleSaveLatestCase() {
    if (!lastResult) return;
    setDemoLoading(true);
    setLoadError(null);
    setLoadStatusCode(null);
    try {
      const saved = await createCase(`最近分析 ${new Date().toLocaleString('zh-CN')}`, lastResult);
      navigate(`/review/${saved.id}`);
    } catch (err: unknown) {
      if (err instanceof CaseApiError) setLoadStatusCode(err.status);
      setLoadError(err instanceof Error ? err.message : '最近分析保存失败');
    } finally {
      setDemoLoading(false);
    }
  }

  function renderLatestSnapshotPreview(snapshot: AnalysisRunResult) {
    const priorityRisk = [...(snapshot.riskFindings ?? [])].sort((a, b) => {
      const levelDelta =
        (RISK_LEVEL_PRIORITY[b.riskLevel] ?? 0) - (RISK_LEVEL_PRIORITY[a.riskLevel] ?? 0);
      return levelDelta || b.confidence - a.confidence;
    })[0];
    const evidenceById = new Map(snapshot.evidenceItems?.map((item) => [item.id, item]) ?? []);
    const riskEvidence = priorityRisk?.evidenceIds
      ?.map((id) => evidenceById.get(id)?.quoteMasked)
      .find(Boolean);
    const fallbackEvidence = snapshot.evidenceItems?.[0]?.quoteMasked;
    const evidenceQuote = riskEvidence ?? fallbackEvidence ?? '暂无证据摘录';

    return (
      <div
        style={{
          width: 'min(720px, 100%)',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: 16,
          textAlign: 'left',
        }}
      >
        <div
          style={{
            background: 'linear-gradient(135deg, rgba(239,68,68,0.03), rgba(255,255,255,1))',
            border: '1px solid rgba(239,68,68,0.12)',
            borderRadius: 12,
            padding: '20px 22px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
            <span style={{
              display: 'inline-flex', width: 8, height: 8, borderRadius: '50%', background: '#ef4444',
            }} />
            <Text strong style={{ fontSize: 14 }}>优先复核风险</Text>
          </div>
          {priorityRisk ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{
                  display: 'inline-flex', alignItems: 'center', padding: '3px 10px',
                  borderRadius: 6, fontSize: 12, fontWeight: 600,
                  color: RISK_LEVEL_META[priorityRisk.riskLevel].color,
                  background: RISK_LEVEL_META[priorityRisk.riskLevel].bg,
                }}>
                  {riskLevelLabel(priorityRisk.riskLevel)}
                </span>
                <span style={{
                  display: 'inline-flex', alignItems: 'center', padding: '3px 10px',
                  borderRadius: 6, fontSize: 12, fontWeight: 500,
                  color: '#475569', background: '#f1f5f9',
                }}>
                  {riskTypeLabel(priorityRisk.riskType)}
                </span>
                <Text strong style={{ fontSize: 20 }}>
                  {confidencePercent(priorityRisk.confidence)}
                </Text>
              </div>
              <Text type="secondary" style={{ fontSize: 13, lineHeight: 1.6 }}>
                进入工作台后，可直接通过或驳回该风险并写入留痕。
              </Text>
            </div>
          ) : (
            <Text type="secondary" style={{ fontSize: 13 }}>
              未识别到风险，仍可保存案件复核实体与关系。
            </Text>
          )}
        </div>

        <div
          style={{
            background: 'linear-gradient(135deg, rgba(37,99,235,0.03), rgba(255,255,255,1))',
            border: '1px solid rgba(37,99,235,0.1)',
            borderRadius: 12,
            padding: '20px 22px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
            <span style={{
              display: 'inline-flex', width: 8, height: 8, borderRadius: '50%', background: '#2563eb',
            }} />
            <Text strong style={{ fontSize: 14 }}>证据摘录</Text>
          </div>
          <Text style={{ fontSize: 13, lineHeight: 1.7, color: '#334155', overflowWrap: 'anywhere' }}>
            {evidenceQuote}
          </Text>
          <div style={{ marginTop: 10 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              保存后自动进入案件复核工作台，逐条执行通过、驳回和留痕。
            </Text>
          </div>
        </div>
      </div>
    );
  }

  function renderSecondaryEntrypoints() {
    return (
      <Space direction="vertical" size={10} style={{ alignItems: 'center' }}>
        <Button
          size="small"
          onClick={() => setSecondaryEntrypointsOpen((open) => !open)}
          aria-expanded={secondaryEntrypointsOpen}
        >
          更多入口
        </Button>
        {secondaryEntrypointsOpen && (
          <Space wrap>
            <Link to="/collectors">
              <Button>去采集中心生成案件</Button>
            </Link>
            <Link to="/import">
              <Button>去导入 / 分析</Button>
            </Link>
            <Link to="/dashboard">
              <Button>返回看板</Button>
            </Link>
          </Space>
        )}
      </Space>
    );
  }

  function renderReviewCapabilityStrip() {
    return (
      <div
        aria-label="复核工作台能力"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          gap: 10,
          width: 'min(560px, 100%)',
          marginTop: 20,
        }}
      >
        {REVIEW_PREVIEW_CAPABILITIES.map((item) => (
          <div
            key={item.label}
            style={{
              padding: '10px 14px',
              borderRadius: 10,
              border: '1px solid #dbeafe',
              background: '#f8fafc',
              textAlign: 'left',
            }}
          >
            <Text strong style={{ color: '#1d4ed8', fontSize: 13 }}>
              {item.label}
            </Text>
            <div>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {item.description}
              </Text>
            </div>
          </div>
        ))}
      </div>
    );
  }

  function renderCaseCreationPreview() {
    const previewTitle = hasLatestSnapshot ? '最近分析快照复核预览' : 'Demo 复核预览';
    const primaryAction = hasLatestSnapshot ? handleSaveLatestCase : handleLoadDemoCase;
    const primaryLabel = hasLatestSnapshot ? '保存并进入复核工作台' : '打开 Demo 复核工作台';

    return (
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        textAlign: 'center',
        padding: '20px 16px 4px',
        margin: '0 auto',
      }}>
        <Title level={3} style={{ marginBottom: 8, fontSize: 22, fontWeight: 700 }}>
          {previewTitle}
        </Title>
        <Text type="secondary" style={{ fontSize: 14, lineHeight: 1.6, maxWidth: 520 }}>
          {previewDescription}
        </Text>
        {renderReviewCapabilityStrip()}


        {hasLatestSnapshot && lastResult ? renderLatestSnapshotPreview(lastResult) : null}

        <div style={{
          marginTop: 24, display: 'flex', flexDirection: 'column',
          alignItems: 'center', gap: 12,
        }}>
          <Button
            type="primary"
            size="large"
            loading={demoLoading}
            onClick={primaryAction}
            style={{
              height: 48, padding: '0 44px', fontSize: 15, fontWeight: 600,
              borderRadius: 12, boxShadow: '0 4px 16px rgba(37,99,235,0.25)',
            }}
          >
            {primaryLabel}
          </Button>
          {renderSecondaryEntrypoints()}
        </div>
      </div>
    );
  }

  // 404 走友好空态而非红色 Alert：用户深链乱填 caseId 时不应看到技术错误页。
  // 其他错误（网络/5xx）保留 Alert 让用户知道是真实异常。
  const isNotFound = loadStatusCode === 404;
  if (loadError && !isNotFound) {
    return <Alert type="error" message={loadError} showIcon />;
  }
  if (isNotFound) {
    return (
      <Card className="p2i-premium-card">
        <Empty
          description={
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 16, fontWeight: 500, marginBottom: 8 }}>
                找不到该复核案件
              </div>
              <div style={{ color: 'rgba(0, 0, 0, 0.55)', fontSize: 13, lineHeight: 1.6 }}>
                案件 ID <Text code>{caseId}</Text> 不存在或已被删除。<br />
                请从下方入口重新选择，或载入 Demo 案例快速体验复核流程。
              </div>
            </div>
          }
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        >
          <Space direction="vertical" style={{ alignItems: 'center' }}>
            <Button
              type="primary"
              size="large"
              loading={demoLoading}
              onClick={handleLoadDemoCase}
            >
              载入 Demo 案例
            </Button>
            {renderSecondaryEntrypoints()}
          </Space>
        </Empty>
      </Card>
    );
  }
  if (!caseId) {
    return (
      <div className="import-stage">
        <section className="import-hero review-hero">
          <div className="import-hero__content">
            <Tag className="import-hero__eyebrow">案件复核</Tag>
            <Title level={1} className="import-hero__title">
              案件复核工作台
            </Title>
            <p className="import-hero__subtitle">{previewDescription}</p>
          </div>

          <div className="import-hero__panel">
            <div className="import-hero__orb import-hero__orb--blue" />
            <div className="import-hero__orb import-hero__orb--cyan" />
            {hasLatestSnapshot ? (
              <>
                <div className="import-hero__metric">
                  <strong>{entitiesCount}</strong>
                  <span>个实体</span>
                </div>
                <div className="import-hero__metric">
                  <strong>{risksCount}</strong>
                  <span>个风险</span>
                </div>
                <div className="import-hero__metric">
                  <strong>{relationsCount}</strong>
                  <span>条关系</span>
                </div>
              </>
            ) : (
              <>
                <div className="import-hero__metric">
                  <strong>{DEMO_INTEL.length}</strong>
                  <span>条样本</span>
                </div>
                <div className="import-hero__metric">
                  <strong>高危</strong>
                  <span>风险等级</span>
                </div>
                <div className="import-hero__metric">
                  <strong>3</strong>
                  <span>可复核类型</span>
                </div>
              </>
            )}
          </div>
        </section>

        <Card className="p2i-premium-card" style={{ marginBottom: 16 }}>
          <div
            aria-label="案件复核指标"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
              gap: 12,
            }}
          >
            {[
              { label: '案件总数', value: caseListSummary.total, color: '#1d4ed8' },
              { label: '待复核', value: caseListSummary.newCount, color: '#ea580c' },
              { label: '复核中', value: caseListSummary.inReviewCount, color: '#7c3aed' },
              { label: '已关闭', value: caseListSummary.closedCount, color: '#16a34a' },
            ].map((item) => (
              <div
                key={item.label}
                style={{
                  padding: '14px 16px',
                  borderRadius: 8,
                  border: '1px solid #e2e8f0',
                  background: '#f8fafc',
                }}
              >
                <Text type="secondary" style={{ fontSize: 12 }}>{item.label}</Text>
                <div style={{ color: item.color, fontSize: 26, fontWeight: 800, lineHeight: 1.2 }}>
                  {item.value}
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p2i-premium-card" title="案件列表">
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
            <Radio.Group
              value={caseStatusFilter}
              onChange={(e) => setCaseStatusFilter(e.target.value)}
              optionType="button"
              size="small"
            >
              <Radio.Button value="all">全部</Radio.Button>
              <Radio.Button value="new">新建</Radio.Button>
              <Radio.Button value="in_review">复核中</Radio.Button>
              <Radio.Button value="closed">已关闭</Radio.Button>
            </Radio.Group>
            <Button onClick={() => setCaseEntrypointsOpen((open) => !open)}>
              打开 Demo / 最近分析入口
            </Button>
          </div>
          {caseListError ? (
            <Alert type="error" message={caseListError} showIcon style={{ marginBottom: 16 }} />
          ) : null}
          <Table<CaseListItem>
            rowKey="id"
            columns={CASE_LIST_COLUMNS}
            dataSource={filteredCaseList}
            loading={caseListLoading}
            pagination={false}
            locale={{ emptyText: '暂无案件，可打开 Demo / 最近分析入口生成复核案件' }}
          />
        </Card>

        {caseEntrypointsOpen ? (
          <Card className="p2i-premium-card" style={{ marginTop: 16 }}>
            {renderCaseCreationPreview()}
          </Card>
        ) : null}
      </div>
    );
  }
  if (!caseData) return <Empty description="正在加载案件" />;

  const snapshot = caseData.analysisSnapshot;
  const entities = snapshot.entities ?? [];
  const risks = snapshot.riskFindings ?? [];
  const relations = snapshot.relations ?? [];
  const evidenceItems = snapshot.evidenceItems ?? [];

  const filteredEntities = statusFilter === 'all' ? entities : entities.filter((e) => matchesStatusFilter('entity', e.id));
  const filteredRisks = statusFilter === 'all' ? risks : risks.filter((r) => matchesStatusFilter('risk', r.id));
  const filteredRelations = statusFilter === 'all' ? relations : relations.filter((r) => matchesStatusFilter('relation', r.id));
  const reportId = snapshot.report?.id;
  const entityById = new Map(entities.map((item) => [item.id, item]));
  const evidenceById = new Map(evidenceItems.map((item) => [item.id, item]));

  const relationLabel = (record: Relation) => {
    const source = entityById.get(record.sourceEntityId)?.valueMasked ?? record.sourceEntityId;
    const target = entityById.get(record.targetEntityId)?.valueMasked ?? record.targetEntityId;
    return `${source} -> ${target}`;
  };

  const renderEvidenceSummary = (evidenceIds: string[]) => {
    const uniqueEvidenceIds = Array.from(new Set(evidenceIds));
    const quotes = Array.from(
      new Set(
        uniqueEvidenceIds
          .map((id) => evidenceById.get(id)?.quoteMasked)
          .filter((quote): quote is string => Boolean(quote)),
      ),
    );
    const missingCount = uniqueEvidenceIds.filter((id) => !evidenceById.get(id)?.quoteMasked).length;

    if (!quotes.length) {
      return (
        <Space direction="vertical" size={4}>
          <Text type="secondary">未找到证据摘录</Text>
          {missingCount > 0 ? (
            <Text type="secondary">另 {missingCount} 条证据摘录缺失</Text>
          ) : null}
        </Space>
      );
    }

    return (
      <Space direction="vertical" size={4}>
        {quotes.slice(0, 2).map((quote, index) => (
          <Text key={`${quote}-${index}`} style={{ overflowWrap: 'anywhere' }}>
            {quote}
          </Text>
        ))}
        {quotes.length > 2 ? (
          <Text type="secondary">另 {quotes.length - 2} 条证据</Text>
        ) : null}
        {missingCount > 0 ? (
          <Text type="secondary">另 {missingCount} 条证据摘录缺失</Text>
        ) : null}
      </Space>
    );
  };

  const decisionTag = (targetType: ReviewDecision['targetType'], targetId: string) => {
    const item = decisionByTarget.get(`${targetType}:${targetId}`);
    if (!item) return <Tag>未复核</Tag>;
    const color = item.decision === 'approved' ? 'green' : item.decision === 'rejected' ? 'red' : 'gold';
    return <Tag color={color}>{decisionLabel(item.decision)}</Tag>;
  };

  const reviewButtons = (
    targetType: ReviewDecision['targetType'],
    targetId: string,
    targetTypeLabel: string,
    targetLabel: string,
    rowIndex: number,
  ) => {
    const key = `${targetType}:${targetId}`;
    const accessibleLabel = `${targetTypeLabel} ${targetLabel} 第 ${rowIndex + 1} 行`;
    return (
      <Space>
        <Button
          size="small"
          aria-label={`通过${accessibleLabel}`}
          loading={savingTarget === key}
          disabled={savingTarget !== null}
          onClick={() => decide(targetType, targetId, 'approved', targetLabel)}
        >
          通过
        </Button>
        <Button
          size="small"
          aria-label={`驳回${accessibleLabel}`}
          loading={savingTarget === key}
          disabled={savingTarget !== null}
          onClick={() => decide(targetType, targetId, 'rejected', targetLabel)}
        >
          驳回
        </Button>
      </Space>
    );
  };

  const entityColumns: ColumnsType<Entity> = [
    { title: '实体', dataIndex: 'valueMasked', ellipsis: true },
    { title: '类型', dataIndex: 'type', render: (value: Entity['type']) => <Tag>{entityTypeLabel(value)}</Tag> },
    { title: '证据摘录', dataIndex: 'evidenceIds', render: renderEvidenceSummary },
    { title: '置信度', dataIndex: 'confidence', render: confidencePercent },
    { title: '状态', render: (_value, record) => decisionTag('entity', record.id) },
    {
      title: '复核',
      render: (_value, record, index) => (
        reviewButtons('entity', record.id, '实体', record.valueMasked, index)
      ),
    },
  ];

  const riskColumns: ColumnsType<RiskFinding> = [
    { title: '风险类型', dataIndex: 'riskType', render: (value: RiskType) => riskTypeLabel(value) },
    {
      title: '等级',
      dataIndex: 'riskLevel',
      render: (value: RiskLevel) => <Tag color={riskLevelColor(value)}>{riskLevelLabel(value)}</Tag>,
    },
    { title: '证据摘录', dataIndex: 'evidenceIds', render: renderEvidenceSummary },
    { title: '置信度', dataIndex: 'confidence', render: confidencePercent },
    { title: '状态', render: (_value, record) => decisionTag('risk', record.id) },
    {
      title: '复核',
      render: (_value, record, index) => (
        reviewButtons('risk', record.id, '风险', riskTypeLabel(record.riskType), index)
      ),
    },
  ];

  const relationColumns: ColumnsType<Relation> = [
    {
      title: '关系',
      render: (_value, record) => relationLabel(record),
    },
    { title: '类型', dataIndex: 'relationType', render: (value: Relation['relationType']) => relationTypeLabel(value) },
    { title: '证据摘录', dataIndex: 'evidenceIds', render: renderEvidenceSummary },
    { title: '置信度', dataIndex: 'confidence', render: confidencePercent },
    { title: '状态', render: (_value, record) => decisionTag('relation', record.id) },
    {
      title: '复核',
      render: (_value, record, index) => (
        reviewButtons('relation', record.id, '关系', relationLabel(record), index)
      ),
    },
  ];

  const evidenceColumns: ColumnsType<EvidenceItem> = [
    { title: '来源', dataIndex: 'sourceIntelId' },
    {
      title: '摘录',
      dataIndex: 'quoteMasked',
      render: (value) => <Text style={{ overflowWrap: 'anywhere' }}>{String(value)}</Text>,
    },
    { title: '类型', dataIndex: 'evidenceType', render: (value: EvidenceType) => <Tag>{evidenceTypeLabel(value)}</Tag> },
  ];

  // 分页收口：单个案件常有数十条待复核项，全量铺开会形成"按钮墙"。
  // 默认每页 8 条、单页时隐藏分页器，既压住密度又不影响只有少量项的 Demo。
  const reviewPagination = { pageSize: 8, hideOnSinglePage: true, showSizeChanger: false } as const;

  return (
    <div className="import-stage">
      <section className="import-hero review-hero">
        <div className="import-hero__content">
          <Tag className="import-hero__eyebrow">案件复核</Tag>
          <Title level={1} className="import-hero__title">
            {caseData.title}
          </Title>
          <p className="import-hero__subtitle">人工确认实体、风险和关系，保留证据绑定与复核决策。</p>
          <Space wrap>
            <Tag>{caseStatusLabel(caseData.status)}</Tag>
            <Tag>{entities.length} 个实体</Tag>
            <Tag>{risks.length} 个风险</Tag>
            <Tag>{decisions.length} 条复核记录</Tag>
          </Space>
        </div>
      </section>

      <Card className="p2i-premium-card" style={{ marginBottom: 16 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 24, flexWrap: 'wrap' }}>
            <Text strong style={{ fontSize: 14 }}>复核摘要</Text>
            <div style={{ display: 'flex', gap: 12 }}>
              <div style={{ textAlign: 'center', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 6, padding: '8px 16px' }}>
                <Text type="secondary" style={{ fontSize: 12 }}>已通过</Text>
                <br /><Text strong style={{ fontSize: 18, color: '#16a34a' }}>{reviewSummary.approved}</Text>
              </div>
              <div style={{ textAlign: 'center', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 6, padding: '8px 16px' }}>
                <Text type="secondary" style={{ fontSize: 12 }}>已驳回</Text>
                <br /><Text strong style={{ fontSize: 18, color: '#dc2626' }}>{reviewSummary.rejected}</Text>
              </div>
              <div style={{ textAlign: 'center', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 6, padding: '8px 16px' }}>
                <Text type="secondary" style={{ fontSize: 12 }}>待复核</Text>
                <br /><Text strong style={{ fontSize: 18, color: '#64748b' }}>{reviewSummary.pending}</Text>
              </div>
            </div>
            <div style={{ marginLeft: 'auto' }}>
              <Radio.Group
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                optionType="button"
                size="small"
              >
                <Radio.Button value="all">全部</Radio.Button>
                <Radio.Button value="pending">待复核</Radio.Button>
                <Radio.Button value="approved">已通过</Radio.Button>
                <Radio.Button value="rejected">已驳回</Radio.Button>
              </Radio.Group>
            </div>
          </div>
          <Text type="secondary" style={{ display: 'block', marginTop: 12, fontSize: 12 }}>
            每次通过/驳回都会写入复核记录。
          </Text>
        </div>
      </Card>

      {saveError ? (
        <Alert
          type="error"
          message={saveError}
          showIcon
          style={{ marginBottom: 16 }}
        />
      ) : null}
      {saveSuccess ? (
        <Alert
          type="success"
          message={saveSuccess}
          showIcon
          style={{ marginBottom: 16 }}
        />
      ) : null}

      <Card className="p2i-premium-card" title="风险复核">
        <Table rowKey="id" columns={riskColumns} dataSource={filteredRisks} pagination={reviewPagination} />
      </Card>

      <Card className="p2i-premium-card" title="实体复核" style={{ marginTop: 16 }}>
        <Table rowKey="id" columns={entityColumns} dataSource={filteredEntities} pagination={reviewPagination} />
      </Card>

      <Card className="p2i-premium-card" title="关系复核" style={{ marginTop: 16 }}>
        <Table rowKey="id" columns={relationColumns} dataSource={filteredRelations} pagination={reviewPagination} />
      </Card>

      <Collapse
        className="p2i-premium-card"
        style={{ marginTop: 16 }}
        items={[
          {
            key: 'evidence',
            label: `证据明细（${evidenceItems.length} 条）`,
            children: (
              <Table rowKey="id" columns={evidenceColumns} dataSource={evidenceItems} pagination={reviewPagination} />
            ),
          },
        ]}
      />

      {reportId ? (
        <Button
          type="primary"
          size="large"
          style={{ marginTop: 16 }}
          onClick={() => navigate(`/report/${reportId}`, {
            state: {
              analysisSnapshot: snapshot,
              reviewDecisions: decisions,
            },
          })}
        >
          导出复核报告
        </Button>
      ) : null}
    </div>
  );
}

export default ReviewPage;
