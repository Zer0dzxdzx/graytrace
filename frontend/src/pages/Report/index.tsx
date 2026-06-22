import { useEffect, useState } from 'react';
import { useParams, Link, useLocation, useNavigate } from 'react-router-dom';
import { App, Card, Typography, Divider, Alert, Button, Empty, Tag, Tooltip, Space } from 'antd';
import type { EvidenceItem, QualityIssue, ReportSection, Entity } from '../../../../contracts/generated/types';
import type { AnalysisRunResult } from '../../api/analyze';
import { useAnalysisStore } from '../../store/analysisStore';
import { QUALITY_ISSUE_META } from '../../constants/colors';
import { ENTITY_COLORS, ENTITY_TYPE_LABELS, RELATION_LABELS } from '../../components/RelationGraph/graphConfig';
import { toMarkdown } from './toMarkdown';
import { toPrintHtml } from './toPrintHtml';
import {
  buildDisposalPlan,
  priorityLabel,
  priorityTagColor,
} from './disposalPlan';
import { buildEvidenceMetrics, formatReportSectionHeading } from './reportDisplay';

const { Text, Title } = Typography;

const severityAlertType: Record<string, 'error' | 'warning' | 'info'> = {
  critical: 'error',
  warning: 'warning',
  info: 'info',
};

const HERO_FLOW_STEPS = ['输入情报', 'Agent 清洗', '证据绑定', '风险研判'];
function IconAim() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="6" />
      <circle cx="12" cy="12" r="2" />
    </svg>
  );
}

function sectionIdOf(idx: number) {
  return `section-${String(idx + 1).padStart(3, '0')}`;
}

function ReportPage() {
  const { id } = useParams<{ id: string }>();
  const lastResult = useAnalysisStore((s) => s.lastResult);
  const { message } = App.useApp();
  const location = useLocation() as ReturnType<typeof useLocation> & {
    state?: { analysisSnapshot?: unknown; reviewDecisions?: unknown };
  };
  const navigate = useNavigate();
  const routeState = location.state && typeof location.state === 'object'
    ? location.state
    : {};
  const stateSnapshot = routeState.analysisSnapshot as AnalysisRunResult | undefined;
  const data = stateSnapshot ?? lastResult ?? null;
  const reviewDecisions = Array.isArray(routeState.reviewDecisions)
    ? routeState.reviewDecisions
    : [];
  const reportEvidenceKey = data?.report?.id ?? id ?? 'report';
  const [expandedEvidenceSections, setExpandedEvidenceSections] = useState<Set<string>>(() => new Set());

  const toggleEvidenceSection = (sectionKey: string) => {
    setExpandedEvidenceSections((current) => {
      const next = new Set(current);
      if (next.has(sectionKey)) next.delete(sectionKey);
      else next.add(sectionKey);
      return next;
    });
  };

  useEffect(() => {
    setExpandedEvidenceSections(new Set());
  }, [reportEvidenceKey]);

  // Hash anchor scroll: #entity-{entityId} → find matching section → scroll to it
  useEffect(() => {
    const hash = location.hash;
    if (!hash?.startsWith('#entity-')) return;

    const entityId = hash.slice('#entity-'.length);
    if (!entityId || !data?.entities) return;

    const entity = data.entities.find((e) => e.id === entityId);
    if (!entity?.evidenceIds?.length) return;

    const report = data.report;
    if (!report?.sections) return;

    const entityEvidenceSet = new Set(entity.evidenceIds);
    const sectionIndex = report.sections.findIndex((section) =>
      section.evidenceIds?.some((evId) => entityEvidenceSet.has(evId)),
    );

    if (sectionIndex === -1) return;

    const el = document.getElementById(sectionIdOf(sectionIndex));
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [location.hash, data]);

  /* ---- empty / error states ---- */

  if (!data) {
    return (
      <div className="import-stage">
        <section
          className="import-hero"
          style={{
            background:
              'radial-gradient(circle at 14% 18%, rgba(124,58,237,0.18), transparent 30%),' +
              'radial-gradient(circle at 84% 24%, rgba(139,92,246,0.16), transparent 28%),' +
              'linear-gradient(135deg, rgba(255,255,255,0.94), rgba(245,243,255,0.84))',
            border: '1px solid rgba(124,58,237,0.1)',
          }}
        >
          <div className="import-hero__content">
            <Tag
              className="import-hero__eyebrow"
              style={{
                border: '1px solid rgba(124,58,237,0.18)',
                background: 'rgba(124,58,237,0.08)',
                color: '#6d28d9',
              }}
            >
              第四步 · 风险研判
            </Tag>
            <Title level={1} className="import-hero__title">
              研判报告与对抗方案
            </Title>
            <p className="import-hero__subtitle">
              结构化研判报告，所有结论绑定证据，质检层标记无证据/敏感泄漏
            </p>
            <div className="import-hero__flow" aria-label="情报分析链路">
              {HERO_FLOW_STEPS.map((step) => (
                <span
                  key={step}
                  style={
                    step === '风险研判'
                      ? {
                          background: 'rgba(124,58,237,0.14)',
                          border: '1px solid rgba(124,58,237,0.34)',
                          color: '#6d28d9',
                          boxShadow: '0 10px 28px rgba(124,58,237,0.18)',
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
                background: '#7c3aed',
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
                background: '#8b5cf6',
              }}
            />
            <div className="import-hero__metric">
              <strong>-</strong>
              <span>报告章节</span>
            </div>
            <div className="import-hero__metric">
              <strong>-</strong>
              <span>质检问题</span>
            </div>
          </div>
        </section>

        <Card className="import-ingest-card p2i-premium-card">
          <Alert
            type="info"
            message="当前浏览器没有报告缓存"
            description={
              <span>
                {id ? <>当前地址指向 Report ID: <Text code>{id}</Text>，但本地状态中没有可核对的报告。</> : '本地状态中没有可核对的报告。'}
                {' '}请重新导入情报生成报告。
                {' '}<Link to="/import">前往导入页</Link>
              </span>
            }
            showIcon
          />
          <div style={{ marginTop: 16 }}>
            <Link to="/import">
              <Button type="primary">导入 JSON 数据</Button>
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  if (!data.report) {
    return (
      <div className="import-stage">
        <section
          className="import-hero"
          style={{
            background:
              'radial-gradient(circle at 14% 18%, rgba(124,58,237,0.18), transparent 30%),' +
              'radial-gradient(circle at 84% 24%, rgba(139,92,246,0.16), transparent 28%),' +
              'linear-gradient(135deg, rgba(255,255,255,0.94), rgba(245,243,255,0.84))',
            border: '1px solid rgba(124,58,237,0.1)',
          }}
        >
          <div className="import-hero__content">
            <Tag
              className="import-hero__eyebrow"
              style={{
                border: '1px solid rgba(124,58,237,0.18)',
                background: 'rgba(124,58,237,0.08)',
                color: '#6d28d9',
              }}
            >
              第四步 · 风险研判
            </Tag>
            <Title level={1} className="import-hero__title">
              研判报告与对抗方案
            </Title>
            <p className="import-hero__subtitle">
              结构化研判报告，所有结论绑定证据，质检层标记无证据/敏感泄漏
            </p>
            <div className="import-hero__flow" aria-label="情报分析链路">
              {HERO_FLOW_STEPS.map((step) => (
                <span
                  key={step}
                  style={
                    step === '风险研判'
                      ? {
                          background: 'rgba(124,58,237,0.14)',
                          border: '1px solid rgba(124,58,237,0.34)',
                          color: '#6d28d9',
                          boxShadow: '0 10px 28px rgba(124,58,237,0.18)',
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
                background: '#7c3aed',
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
                background: '#8b5cf6',
              }}
            />
            <div className="import-hero__metric">
              <strong>-</strong>
              <span>报告章节</span>
            </div>
            <div className="import-hero__metric">
              <strong>-</strong>
              <span>质检问题</span>
            </div>
          </div>
        </section>

        <Card className="import-ingest-card p2i-premium-card">
          <Empty description="未找到分析报告">
            <Link to="/dashboard">
              <Button type="primary">返回看板</Button>
            </Link>
          </Empty>
        </Card>
      </div>
    );
  }

  const report = data.report;
  const reportDisplayId = report.id || id || '';

  if (id && report.id && id !== report.id) {
    return (
      <div className="import-stage">
        <section
          className="import-hero"
          style={{
            background:
              'radial-gradient(circle at 14% 18%, rgba(124,58,237,0.18), transparent 30%),' +
              'radial-gradient(circle at 84% 24%, rgba(139,92,246,0.16), transparent 28%),' +
              'linear-gradient(135deg, rgba(255,255,255,0.94), rgba(245,243,255,0.84))',
            border: '1px solid rgba(124,58,237,0.1)',
          }}
        >
          <div className="import-hero__content">
            <Tag
              className="import-hero__eyebrow"
              style={{
                border: '1px solid rgba(124,58,237,0.18)',
                background: 'rgba(124,58,237,0.08)',
                color: '#6d28d9',
              }}
            >
              第四步 · 风险研判
            </Tag>
            <Title level={1} className="import-hero__title">
              研判报告与对抗方案
            </Title>
            <p className="import-hero__subtitle">
              结构化研判报告，所有结论绑定证据，质检层标记无证据/敏感泄漏
            </p>
            <div className="import-hero__flow" aria-label="情报分析链路">
              {HERO_FLOW_STEPS.map((step) => (
                <span
                  key={step}
                  style={
                    step === '风险研判'
                      ? {
                          background: 'rgba(124,58,237,0.14)',
                          border: '1px solid rgba(124,58,237,0.34)',
                          color: '#6d28d9',
                          boxShadow: '0 10px 28px rgba(124,58,237,0.18)',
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
                background: '#7c3aed',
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
                background: '#8b5cf6',
              }}
            />
            <div className="import-hero__metric">
              <strong>-</strong>
              <span>报告章节</span>
            </div>
            <div className="import-hero__metric">
              <strong>-</strong>
              <span>质检问题</span>
            </div>
          </div>
        </section>

        <Card className="import-ingest-card p2i-premium-card">
          <Empty description="未找到 ID 对应的分析报告">
            <Link to="/dashboard">
              <Button type="primary">返回看板</Button>
            </Link>
          </Empty>
        </Card>
      </div>
    );
  }

  /* ---- happy path ---- */

  const analysisData = data;
  const evidenceMap = new Map<string, EvidenceItem>();
  for (const item of analysisData.evidenceItems ?? []) {
    evidenceMap.set(item.id, item);
  }

  const issuesBySection = new Map<string, QualityIssue[]>();
  for (const issue of report.qualityIssues ?? []) {
    if (!issue.sectionId) continue;
    const arr = issuesBySection.get(issue.sectionId) ?? [];
    arr.push(issue);
    issuesBySection.set(issue.sectionId, arr);
  }

  const cleanIntelByRawId = new Map<string, string>();
  for (const ci of analysisData.cleanIntels ?? []) {
    cleanIntelByRawId.set(ci.rawIntelId, ci.id);
  }

  const entitiesByEvidenceId = new Map<string, Entity[]>();
  const entityById = new Map<string, Entity>();
  for (const entity of analysisData.entities ?? []) {
    entityById.set(entity.id, entity);
    for (const evId of entity.evidenceIds) {
      const arr = entitiesByEvidenceId.get(evId) ?? [];
      arr.push(entity);
      entitiesByEvidenceId.set(evId, arr);
    }
  }

  const totalIssues = report.qualityIssues?.length ?? 0;
  const criticalIssues = (report.qualityIssues ?? []).filter((i) => i.severity === 'critical').length;

  const sectionEvidenceChains = report.sections.map((section) => {
    const eIds = section.evidenceIds ?? [];
    const resolvedIds = eIds.filter((evId) => evidenceMap.has(evId));

    const entities: Entity[] = [];
    const seen = new Set<string>();
    for (const evId of resolvedIds) {
      const ev = evidenceMap.get(evId);
      if (!ev) continue;
      seen.add(ev.sourceIntelId);
      const ciId = cleanIntelByRawId.get(ev.sourceIntelId);
      if (ciId) seen.add(ciId);
      const linked = entitiesByEvidenceId.get(evId) ?? [];
      for (const ent of linked) {
        if (!seen.has(ent.id)) {
          seen.add(ent.id);
          entities.push(ent);
        }
      }
    }

    const entityIds = new Set(entities.map((e) => e.id));
    const relations = (analysisData.relations ?? []).filter(
      (r) => entityIds.has(r.sourceEntityId) && entityIds.has(r.targetEntityId),
    );

    return { resolvedEvidenceIds: resolvedIds, sectionEntities: entities, sectionRelations: relations };
  });

  const sectionCount = report.sections.length;
  const evidenceMetrics = buildEvidenceMetrics(report, analysisData.evidenceItems ?? []);
  const disposalPlan = buildDisposalPlan({
    entities: analysisData.entities ?? [],
    evidenceItems: analysisData.evidenceItems ?? [],
    riskFindings: analysisData.riskFindings ?? [],
  });

  function handleExportMarkdown() {
    const md = toMarkdown({
      report,
      entities: analysisData.entities,
      clusters: undefined,
      evidenceItems: analysisData.evidenceItems ?? [],
      riskFindings: analysisData.riskFindings ?? [],
      reviewDecisions,
    });
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const date = new Date().toISOString().slice(0, 10);
    a.download = `report-${report.id || 'unknown'}-${date}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    message.success('Markdown 报告已导出');
  }

  function handleExportPDF() {
    const html = toPrintHtml({
      report,
      entities: analysisData.entities,
      clusters: undefined,
      evidenceItems: analysisData.evidenceItems ?? [],
      riskFindings: analysisData.riskFindings ?? [],
      reviewDecisions,
    });

    const iframe = document.createElement('iframe');
    iframe.style.display = 'none';
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument ?? iframe.contentWindow!.document;
    doc.write(html);
    doc.close();

    iframe.contentWindow!.addEventListener('afterprint', () => {
      document.body.removeChild(iframe);
    });
    iframe.contentWindow!.focus();

    // print() 会阻塞到打印对话框关闭，必须先弹反馈再 print，否则点击像没反应。
    // defer 一拍让 toast 先绘制，再唤起阻塞式打印窗口。
    message.success('正在打开打印窗口，请选择"另存为 PDF"完成导出');
    setTimeout(() => {
      iframe.contentWindow!.print();
    }, 60);
  }

  return (
    <div className="import-stage">
      {/* ===== Hero ===== */}
      <section
        className="import-hero"
        style={{
          background:
            'radial-gradient(circle at 14% 18%, rgba(124,58,237,0.18), transparent 30%),' +
            'radial-gradient(circle at 84% 24%, rgba(139,92,246,0.16), transparent 28%),' +
            'linear-gradient(135deg, rgba(255,255,255,0.94), rgba(245,243,255,0.84))',
          border: '1px solid rgba(124,58,237,0.1)',
        }}
      >
        <div className="import-hero__content">
          <Tag
            className="import-hero__eyebrow"
            style={{
              border: '1px solid rgba(124,58,237,0.18)',
              background: 'rgba(124,58,237,0.08)',
              color: '#6d28d9',
            }}
          >
            第四步 · 风险研判
          </Tag>
          <Title level={1} className="import-hero__title">
            研判报告与对抗方案
          </Title>
          <p className="import-hero__subtitle">
            结构化研判报告，所有结论绑定证据，质检层标记无证据/敏感泄漏
          </p>
          <div className="import-hero__flow" aria-label="情报分析链路">
            {HERO_FLOW_STEPS.map((step) => (
              <span
                key={step}
                style={
                  step === '风险研判'
                    ? {
                        background: 'rgba(124,58,237,0.14)',
                        border: '1px solid rgba(124,58,237,0.34)',
                        color: '#6d28d9',
                        boxShadow: '0 10px 28px rgba(124,58,237,0.18)',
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
              background: '#7c3aed',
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
              background: '#8b5cf6',
            }}
          />
          <div className="import-hero__metric">
            <strong>{sectionCount}</strong>
            <span>报告章节</span>
          </div>
          <div className="import-hero__metric">
            <strong>{totalIssues}</strong>
            <span>质检问题</span>
          </div>
        </div>
      </section>

      {/* ===== Card 01: 报告概要 ===== */}
      <Card className="import-ingest-card p2i-premium-card">
        <div className="import-panel-heading">
          <span style={{ background: 'rgba(124,58,237,0.1)', color: '#6d28d9' }}>01</span>
          <div style={{ flex: 1 }}>
            <Title level={4} style={{ margin: 0 }}>报告概要</Title>
            <Text type="secondary">Report ID、创建时间与研判标题。</Text>
          </div>
          <Space className="report-export-toolbar">
            <Button onClick={handleExportMarkdown} icon={<span>↓</span>} aria-label="导出 Markdown">
              导出 Markdown
            </Button>
            <Button onClick={handleExportPDF} icon={<span>📄</span>} aria-label="导出 PDF">
              打印 / 导出 PDF
            </Button>
          </Space>
        </div>
        <div style={{
          padding: 20,
          borderRadius: 18,
          background: 'linear-gradient(135deg, rgba(255,255,255,0.92), rgba(245,243,255,0.78))',
          border: '1px solid rgba(124,58,237,0.08)',
        }}>
          <Title level={4} style={{ margin: 0, textAlign: 'center' }}>{report.title}</Title>
          <Divider style={{ margin: '14px 0' }} />
          <div style={{
            display: 'grid',
            gridTemplateColumns: criticalIssues > 0 ? 'repeat(5, 1fr)' : 'repeat(4, 1fr)',
            gap: 16,
          }}>
            <div style={{
              padding: '10px 14px',
              borderRadius: 12,
              background: 'rgba(255,255,255,0.7)',
              border: '1px solid rgba(15,23,42,0.06)',
            }}>
              <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 4 }}>Report ID</Text>
              <Tooltip title={reportDisplayId}>
                <Text
                  code
                  copyable={{ text: reportDisplayId }}
                  style={{ fontSize: 12, cursor: 'pointer' }}
                >
                  {reportDisplayId.slice(0, 8)}…{reportDisplayId.slice(-4)}
                </Text>
              </Tooltip>
            </div>
            <div style={{
              padding: '10px 14px',
              borderRadius: 12,
              background: 'rgba(255,255,255,0.7)',
              border: '1px solid rgba(15,23,42,0.06)',
            }}>
              <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 4 }}>创建时间</Text>
              <Text strong style={{ fontSize: 13 }}>
                {report.createdAt ? new Date(report.createdAt).toLocaleString('zh-CN') : '未知'}
              </Text>
            </div>
            <div style={{
              padding: '10px 14px',
              borderRadius: 12,
              background: 'rgba(255,255,255,0.7)',
              border: '1px solid rgba(15,23,42,0.06)',
            }}>
              <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 4 }}>唯一证据数</Text>
              <Text strong style={{ fontSize: 13 }}>{evidenceMetrics.uniqueEvidenceCount} 条</Text>
            </div>
            <div style={{
              padding: '10px 14px',
              borderRadius: 12,
              background: 'rgba(255,255,255,0.7)',
              border: '1px solid rgba(15,23,42,0.06)',
            }}>
              <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 4 }}>证据引用次数</Text>
              <Text strong style={{ fontSize: 13 }}>{evidenceMetrics.evidenceReferenceCount} 次</Text>
            </div>
            {criticalIssues > 0 && (
              <div style={{
                padding: '10px 14px',
                borderRadius: 12,
                background: 'rgba(254,226,226,0.5)',
                border: '1px solid rgba(220,38,38,0.15)',
              }}>
                <Text type="secondary" style={{ fontSize: 11, display: 'block', marginBottom: 4 }}>严重质检问题</Text>
                <Text strong style={{ fontSize: 13, color: '#dc2626' }}>{criticalIssues} 条</Text>
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* ===== Card 02: 对抗方案清单 ===== */}
      <Card className="import-ingest-card p2i-premium-card">
        <div className="import-panel-heading">
          <span style={{ background: 'rgba(124,58,237,0.1)', color: '#6d28d9' }}>02</span>
          <div>
            <Title level={4} style={{ margin: 0 }}>对抗方案清单</Title>
            <Text type="secondary">每条处置动作绑定证据，方便运营复核和答辩说明。</Text>
          </div>
        </div>
        <div style={{ display: 'grid', gap: 10 }}>
          {disposalPlan.map((item) => (
            <div
              key={item.id}
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(150px, 0.8fr) minmax(180px, 1fr) minmax(220px, 1.4fr)',
                gap: 12,
                alignItems: 'start',
                padding: '12px 14px',
                borderRadius: 14,
                background: 'linear-gradient(135deg, rgba(255,255,255,0.92), rgba(245,243,255,0.7))',
                border: '1px solid rgba(124,58,237,0.1)',
              }}
            >
              <div>
                <Tag color={priorityTagColor(item.priority)} style={{ marginBottom: 6 }}>
                  {priorityLabel(item.priority)}
                </Tag>
                <div>
                  <Text strong>{item.action}</Text>
                </div>
              </div>
              <div>
                <Text type="secondary" style={{ fontSize: 12 }}>对象</Text>
                <br />
                <Text>{item.targetLabel}</Text>
              </div>
              <div>
                <Text type="secondary" style={{ fontSize: 12 }}>原因</Text>
                <br />
                <Text>{item.reason}</Text>
                {item.evidenceIds.length > 0 && (
                  <div style={{ marginTop: 8 }}>
                    <Space size={[4, 4]} wrap>
                      {item.evidenceIds.map((evId) => (
                        <Tag key={evId} color="purple" style={{ margin: 0 }}>
                          证据 {evId}
                        </Tag>
                      ))}
                    </Space>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* ===== Section Cards (03 → 03+N-1) ===== */}
      {report.sections.map((section: ReportSection, idx: number) => {
        const sectionDomId = sectionIdOf(idx);
        const cardNum = String(idx + 3).padStart(2, '0');
        const sectionIssues = issuesBySection.get(sectionDomId) ?? [];
        const hasCritical = sectionIssues.some((i) => i.severity === 'critical');
        const hasIssues = sectionIssues.length > 0;
        const noEvidenceIssues = sectionIssues.filter((i) => i.type === 'no_evidence');
        const evidenceIds = section.evidenceIds ?? [];
        const chain = sectionEvidenceChains[idx];
        const resolvedEvidenceIds = chain.resolvedEvidenceIds;
        const missingEvidenceCount = evidenceIds.length - resolvedEvidenceIds.length;
        const evidenceSectionKey = `${reportEvidenceKey}:${sectionDomId}`;
        const evidenceDetailsExpanded = expandedEvidenceSections.has(evidenceSectionKey);

        return (
          <Card
            key={idx}
            id={sectionDomId}
            className="import-ingest-card p2i-premium-card"
            style={{
              background: hasCritical ? '#fff1f0' : hasIssues ? '#fffbe6' : undefined,
              border: hasCritical ? '1px solid #ffa39e' : undefined,
            }}
          >
            <div className="import-panel-heading">
              <span style={{
                background: hasCritical ? 'rgba(220,38,38,0.12)' : 'rgba(124,58,237,0.1)',
                color: hasCritical ? '#dc2626' : '#6d28d9',
              }}>
                {cardNum}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Title
                    level={5}
                    aria-label={`报告章节标题：${formatReportSectionHeading(section, idx)}`}
                    style={{ margin: 0 }}
                  >
                    {formatReportSectionHeading(section, idx)}
                  </Title>
                  <Tag color="blue" style={{ margin: 0 }}>
                    证据 {resolvedEvidenceIds.length} 条
                  </Tag>
                  {missingEvidenceCount > 0 && (
                    <Tag color="warning" style={{ margin: 0 }}>缺失证据 {missingEvidenceCount} 条</Tag>
                  )}
                  {sectionIssues.map((issue) => {
                    const meta = QUALITY_ISSUE_META[issue.type];
                    return (
                      <Tooltip key={issue.id} title={issue.message}>
                        <Tag color={meta?.color ?? 'default'} style={{ margin: 0, cursor: 'help' }}>
                          {meta?.icon ?? '⚠'} {meta?.label ?? issue.type}
                        </Tag>
                      </Tooltip>
                    );
                  })}
                  {evidenceIds.length > 0 && (
                    <Button
                      type="link"
                      size="small"
                      icon={<IconAim />}
                      onClick={() => navigate(`/dashboard#${sectionDomId}`)}
                      style={{ marginLeft: 'auto' }}
                    >
                      在图谱中查看
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {noEvidenceIssues.length > 0 ? (
              <div>
                <Alert
                  type="warning"
                  message="章节级问题提示"
                  description="本章节存在无证据支撑的论断，以下内容可能缺乏相应证据链支持"
                  showIcon
                  style={{ marginBottom: 8 }}
                />
                <Text>{section.body}</Text>
              </div>
            ) : (
              <Text>{section.body}</Text>
            )}

            {evidenceIds.length > 0 && (
              <div className="report-evidence-summary">
                <div>
                  <Text strong>证据详情</Text>
                  <Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
                    {resolvedEvidenceIds.length} 条可核验证据，默认折叠长摘录与链路细节。
                  </Text>
                </div>
                <Button
                  size="small"
                  onClick={() => toggleEvidenceSection(evidenceSectionKey)}
                  aria-expanded={evidenceDetailsExpanded}
                >
                  {evidenceDetailsExpanded ? '收起证据详情' : '展开证据详情'}
                </Button>
              </div>
            )}

            {evidenceIds.length > 0 && evidenceDetailsExpanded && (
              <div style={{ marginTop: 12 }}>
                {/* Pipeline bar: slim process flow */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 0,
                    padding: '6px 14px',
                    borderRadius: 10,
                    background: 'rgba(15,23,42,0.02)',
                    border: '1px solid rgba(15,23,42,0.06)',
                  }}
                >
                  <Text style={{ fontSize: 10, color: '#94a3b8', marginRight: 10, flexShrink: 0, fontWeight: 600 }}>
                    证据链路
                  </Text>
                  <span style={{
                    fontSize: 10, fontWeight: 600, padding: '1px 8px', borderRadius: 20,
                    color: '#3b82f6', background: 'rgba(59,130,246,0.08)', border: '1px solid rgba(59,130,246,0.2)',
                  }}>
                    原始情报
                  </span>
                  <span style={{ color: '#cbd5e1', fontSize: 10, margin: '0 4px' }}>→</span>
                  <span style={{
                    fontSize: 10, fontWeight: 600, padding: '1px 8px', borderRadius: 20,
                    color: '#10b981', background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.2)',
                  }}>
                    合规清洗
                  </span>
                  <span style={{ color: '#cbd5e1', fontSize: 10, margin: '0 4px' }}>→</span>
                  <span style={{
                    fontSize: 10, fontWeight: 600, padding: '1px 8px', borderRadius: 20,
                    color: '#f59e0b', background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.25)',
                  }}>
                    {chain.sectionEntities.length} 个实体
                  </span>
                  <span style={{ color: '#cbd5e1', fontSize: 10, margin: '0 4px' }}>→</span>
                  <span style={{
                    fontSize: 10, fontWeight: 600, padding: '1px 8px', borderRadius: 20,
                    color: '#7c3aed', background: 'rgba(124,58,237,0.08)', border: '1px solid rgba(124,58,237,0.2)',
                  }}>
                    研判结论
                  </span>
                </div>

                {/* Entity relation cards */}
                {chain.sectionEntities.length > 0 && (
                  <div style={{
                    marginTop: 10,
                    padding: '10px 14px',
                    borderRadius: 10,
                    background: 'rgba(249,250,251,0.6)',
                    border: '1px solid rgba(15,23,42,0.05)',
                  }}>
                    <Text style={{ fontSize: 10, color: '#94a3b8', fontWeight: 600, display: 'block', marginBottom: 8 }}>
                      实体关系
                    </Text>

                    {/* Entity chips row */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: chain.sectionRelations.length > 0 ? 10 : 0 }}>
                      {chain.sectionEntities.map((ent) => (
                        <span
                          key={ent.id}
                          style={{
                            display: 'inline-flex', alignItems: 'center', gap: 5,
                            fontSize: 11, fontWeight: 600,
                            padding: '3px 10px', borderRadius: 14,
                            color: ENTITY_COLORS[ent.type],
                            background: `${ENTITY_COLORS[ent.type]}14`,
                            border: `1px solid ${ENTITY_COLORS[ent.type]}30`,
                          }}
                        >
                          <span style={{
                            display: 'inline-block', width: 7, height: 7, borderRadius: '50%',
                            background: ENTITY_COLORS[ent.type],
                          }} />
                          {ENTITY_TYPE_LABELS[ent.type]}: {ent.valueMasked}
                        </span>
                      ))}
                    </div>

                    {/* Relation arrows between entities */}
                    {chain.sectionRelations.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {chain.sectionRelations.map((rel) => {
                          const src = entityById.get(rel.sourceEntityId);
                          const tgt = entityById.get(rel.targetEntityId);
                          if (!src || !tgt) return null;
                          return (
                            <div
                              key={rel.id}
                              style={{
                                display: 'flex', alignItems: 'center', gap: 8,
                                fontSize: 12, padding: '5px 0',
                              }}
                            >
                              <span style={{
                                fontWeight: 600, color: ENTITY_COLORS[src.type],
                                maxWidth: 130, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                              }}>
                                {src.valueMasked}
                              </span>
                              <Tag style={{
                                fontSize: 10, margin: 0, padding: '0 6px',
                                lineHeight: '18px', borderRadius: 6,
                                color: '#475569', background: '#f1f5f9', border: '1px solid #e2e8f0',
                              }}>
                                {ENTITY_TYPE_LABELS[src.type]}
                              </Tag>

                              <span style={{
                                display: 'inline-flex', alignItems: 'center', gap: 3,
                                color: '#64748b', fontWeight: 600, fontSize: 11,
                              }}>
                                ─<span style={{
                                  padding: '1px 6px', borderRadius: 8,
                                  background: '#fef3c7', color: '#92400e',
                                  border: '1px solid #fcd34d',
                                }}>
                                  {RELATION_LABELS[rel.relationType]}
                                </span>→
                              </span>

                              <Tag style={{
                                fontSize: 10, margin: 0, padding: '0 6px',
                                lineHeight: '18px', borderRadius: 6,
                                color: '#475569', background: '#f1f5f9', border: '1px solid #e2e8f0',
                              }}>
                                {ENTITY_TYPE_LABELS[tgt.type]}
                              </Tag>
                              <span style={{
                                fontWeight: 600, color: ENTITY_COLORS[tgt.type],
                                maxWidth: 130, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                              }}>
                                {tgt.valueMasked}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* No relations fallback */}
                    {chain.sectionRelations.length === 0 && chain.sectionEntities.length > 1 && (
                      <Text type="secondary" style={{ fontSize: 11, display: 'block', marginTop: 4 }}>
                        以上实体由共享证据关联，未检测到直接关系边。
                      </Text>
                    )}
                  </div>
                )}
              </div>
            )}

            {resolvedEvidenceIds.length > 0 && evidenceDetailsExpanded && (
              <div style={{ marginTop: 12 }}>
                {resolvedEvidenceIds.map((evId) => {
                  const evidence = evidenceMap.get(evId) as EvidenceItem;
                  return (
                    <Alert
                      key={evidence.id}
                      type="info"
                      style={{ marginBottom: 8 }}
                      message={
                        <div>
                          <Text style={{ fontSize: 13 }}>...{evidence.quoteMasked}...</Text>
                          <br />
                          <Text type="secondary" style={{ fontSize: 12 }}>
                            类型: {evidence.evidenceType} | 来源: {evidence.sourceIntelId}
                          </Text>
                        </div>
                      }
                    />
                  );
                })}
              </div>
            )}
          </Card>
        );
      })}

      {/* ===== Quality Issues Card ===== */}
      {report.qualityIssues && report.qualityIssues.length > 0 && (
        <Card className="import-ingest-card p2i-premium-card">
          <div className="import-panel-heading">
            <span style={{ background: 'rgba(220,38,38,0.12)', color: '#dc2626' }}>!</span>
            <div>
              <Title level={4} style={{ margin: 0, color: '#cf1322' }}>质检问题</Title>
              <Text type="secondary">以下问题需要在发布前复核确认。</Text>
            </div>
          </div>
          {report.qualityIssues.map((issue: QualityIssue) => (
            <Alert
              key={issue.id}
              type={severityAlertType[issue.severity] ?? 'info'}
              message={
                <span>
                  <Text strong>[{issue.type}]</Text> {issue.message}
                </span>
              }
              style={{ marginBottom: 8 }}
              showIcon
            />
          ))}
        </Card>
      )}

      {/* ===== Action Bar ===== */}
      <div
        className="import-actions import-actions--primary"
        aria-label="报告页操作"
        style={{
          background:
            'linear-gradient(135deg, rgba(245,243,255,0.92), rgba(255,255,255,0.88)),' +
            'radial-gradient(circle at 0% 0%, rgba(124,58,237,0.16), transparent 34%)',
          border: '1px solid rgba(124,58,237,0.16)',
        }}
      >
        <div
          className="import-actions__buttons"
          style={{
            gridTemplateColumns: 'minmax(132px, 1fr) minmax(172px, 1fr)',
          }}
        >
          <Link
            to="/dashboard"
            className="import-completion-rail__button"
            style={{
              background: '#6d28d9',
              boxShadow: '0 14px 30px rgba(124,58,237,0.28)',
              textAlign: 'center',
            }}
          >
            返回分析看板
          </Link>
          <Link
            to="/import"
            className="import-actions__secondary-link"
            style={{
              border: '1px solid rgba(124,58,237,0.22)',
              color: '#6d28d9',
              fontWeight: 800,
            }}
          >
            导入新情报
          </Link>
        </div>
        <div className="import-actions__copy">
          <span style={{ color: '#6d28d9' }}>完成</span>
          <strong>分析链路终点</strong>
          <p>情报分析全链路已完成，可返回看板或导入新数据。</p>
        </div>
      </div>
    </div>
  );
}

export default ReportPage;
