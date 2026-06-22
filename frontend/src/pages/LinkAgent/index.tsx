import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Card, Tag, Typography, Empty, Spin } from 'antd';
import { useAnalysisStore } from '../../store/analysisStore';
import StickyNextCTA from '../../components/StickyNextCTA';
import RelationExplorer from './RelationExplorer';
import type { Entity, EntityType } from '../../../../contracts/generated/types';

const { Text, Title } = Typography;

const HERO_FLOW_STEPS = ['输入情报', 'Agent 清洗', '证据绑定', '风险研判'];

const LINK_PIPELINE_STEPS = [
  {
    label: '规则关联',
    subtitle: '确定性规则',
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
           strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
        <rect x="9" y="3" width="6" height="4" rx="1" />
        <path d="M9 14l2 2 4-4" />
      </svg>
    ),
  },
  {
    label: '向量聚类',
    subtitle: 'DBSCAN聚类',
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
           strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="8" cy="7" r="3" />
        <circle cx="17" cy="7" r="3" />
        <circle cx="8" cy="17" r="3" />
        <circle cx="17" cy="17" r="3" />
        <line x1="10.5" y1="8.5" x2="14.5" y2="8.5" />
        <line x1="8" y1="10" x2="8" y2="14" />
        <line x1="10.5" y1="15.5" x2="14.5" y2="15.5" />
      </svg>
    ),
  },
  {
    label: '实体去重',
    subtitle: 'Jaccard去重',
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
           strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="9" cy="9" r="6" />
        <circle cx="15" cy="15" r="6" />
        <path d="M13.5 10.5L10.5 13.5" />
      </svg>
    ),
  },
];

const LinkPipelineEntryIcon = (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor"
       strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
    <line x1="16" y1="13" x2="8" y2="13" />
    <line x1="16" y1="17" x2="8" y2="17" />
  </svg>
);

const LinkPipelineExitIcon = (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor"
       strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

const ENTITY_TYPE_LABELS: Record<EntityType, string> = {
  account: '账号',
  group: '群组',
  link: '链接',
  platform: '平台',
  tool: '工具',
  amount: '金额',
  slang: '黑话',
  contact: '联系方式',
};

function formatEntities(entities: Entity[]): string {
  const grouped = new Map<EntityType, Entity[]>();
  for (const e of entities) {
    const list = grouped.get(e.type) ?? [];
    list.push(e);
    grouped.set(e.type, list);
  }

  const lines: string[] = [`实体列表 (${entities.length} 条)`, '═════════════════'];

  for (const [type, list] of grouped) {
    lines.push('');
    lines.push(`${ENTITY_TYPE_LABELS[type]} (${list.length}):`);
    for (const e of list) {
      const conf = (e.confidence * 100).toFixed(0);
      lines.push(`  • ${e.valueMasked} (置信度: ${conf}%)`);
    }
  }

  return lines.join('\n');
}

export default function LinkAgentPage() {
  const lastResult = useAnalysisStore((s) => s.lastResult);

  const hasData = !!(lastResult && lastResult.entities.length > 0);
  const entities: Entity[] = lastResult?.entities ?? [];
  const relations = lastResult?.relations ?? [];

  // Brief mount animation
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setMounted(true), 300);
    return () => clearTimeout(t);
  }, []);

  const showLoading = !mounted && !hasData;
  const showEmpty = mounted && !hasData;

  const entityCount = entities.length;
  const relationTypeCount = hasData ? new Set(relations.map((r) => r.relationType)).size : 0;

  const entitiesText = hasData ? formatEntities(entities) : '';

  return (
    <div className="import-stage">
      {/* ===== Hero ===== */}
      <section
        className="import-hero"
        style={{
          background:
            'radial-gradient(circle at 14% 18%, rgba(249,115,22,0.22), transparent 30%),' +
            'radial-gradient(circle at 84% 24%, rgba(251,146,60,0.16), transparent 28%),' +
            'linear-gradient(135deg, rgba(255,255,255,0.94), rgba(255,247,237,0.84))',
          border: '1px solid rgba(249,115,22,0.12)',
        }}
      >
        <div className="import-hero__content">
          <Tag
            className="import-hero__eyebrow"
            style={{
              border: '1px solid rgba(249,115,22,0.22)',
              background: 'rgba(249,115,22,0.1)',
              color: '#c2410c',
            }}
          >
            第三步 · 证据绑定
          </Tag>
          <Title level={1} className="import-hero__title">
            证据绑定引擎
          </Title>
          <p className="import-hero__subtitle">
            基于共享证据来源的规则关联 + 可选 Embedding 聚类。不调 LLM。
          </p>
          <div className="import-hero__flow" aria-label="情报分析链路">
            {HERO_FLOW_STEPS.map((step) => (
              <span
                key={step}
                style={
                  step === '证据绑定'
                    ? {
                        background: 'rgba(249,115,22,0.14)',
                        border: '1px solid rgba(249,115,22,0.34)',
                        color: '#c2410c',
                        boxShadow: '0 10px 28px rgba(249,115,22,0.18)',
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
              background: '#ea580c',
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
              background: '#fb923c',
            }}
          />
          <div className="import-hero__metric">
            <strong>{hasData ? relationTypeCount : 5}</strong>
            <span>关系类型</span>
          </div>
          <div className="import-hero__metric">
            <strong>{hasData ? entityCount : 14}</strong>
            <span>实体</span>
          </div>
        </div>
      </section>

      {/* ===== Workspace Card 01: 能力说明 ===== */}
      <Card className="import-ingest-card p2i-premium-card">
        <div className="import-panel-heading">
          <span style={{ background: 'rgba(249,115,22,0.1)', color: '#ea580c' }}>01</span>
          <div>
            <Title level={4} style={{ margin: 0 }}>
              Agent 核心能力
            </Title>
            <Text type="secondary">基于规则 + 可选聚类的证据绑定链路，不调 LLM，结果可解释可追溯。</Text>
          </div>
        </div>

        {/* ===== Pipeline Flow ===== */}
        <div className="link-pipeline-flow">
          {/* Entry */}
          <div className="link-pipeline-node link-pipeline-node--entry">
            <div className="link-pipeline-node__icon">{LinkPipelineEntryIcon}</div>
            <span className="link-pipeline-node__label">原始实体</span>
          </div>

          <div className="link-pipeline-connector">
            <div className="link-pipeline-connector__line" />
            <div className="link-pipeline-connector__dot" />
          </div>

          {/* Steps */}
          {LINK_PIPELINE_STEPS.map((step, i) => (
            <div key={step.label} style={{ display: 'flex', alignItems: 'center', gap: 0 }}>
              <div className="link-pipeline-step">
                <div className="link-pipeline-step__icon">{step.icon}</div>
                <div className="link-pipeline-step__title">{step.label}</div>
                <div className="link-pipeline-step__subtitle">{step.subtitle}</div>
              </div>
              {i < LINK_PIPELINE_STEPS.length - 1 && (
                <div className="link-pipeline-connector">
                  <div className="link-pipeline-connector__line" />
                  <div className="link-pipeline-connector__dot" />
                </div>
              )}
            </div>
          ))}

          {/* Final connector */}
          <div className="link-pipeline-connector">
            <div className="link-pipeline-connector__line" />
            <div className="link-pipeline-connector__dot link-pipeline-connector__dot--alt" />
          </div>

          {/* Exit */}
          <div className="link-pipeline-node link-pipeline-node--exit">
            <div className="link-pipeline-node__icon">{LinkPipelineExitIcon}</div>
            <span className="link-pipeline-node__label">清洗图谱</span>
          </div>
        </div>
      </Card>

      {/* ===== Workspace Card 02: 实体列表 + 关系图谱 ===== */}
      <Card className="import-ingest-card p2i-premium-card">
        <div className="import-panel-heading">
          <span style={{ background: 'rgba(249,115,22,0.1)', color: '#ea580c' }}>02</span>
          <div>
            <Title level={4} style={{ margin: 0 }}>
              实体列表 → 关系图谱
            </Title>
            <Text type="secondary">
              {hasData
                ? `共 ${entityCount} 个实体、${relations.length} 条关系边，可筛选检索浏览。`
                : '运行分析后展示实体列表与关系浏览视图。'}
            </Text>
          </div>
        </div>

        {showLoading && (
          <div style={{ textAlign: 'center', padding: '60px 0' }}>
            <Spin size="large" />
            <div style={{ color: '#94a3b8', fontSize: 13, marginTop: 16 }}>正在加载分析结果...</div>
          </div>
        )}

        {showEmpty && (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="暂无实体与关系数据"
            style={{ padding: '60px 0' }}
          >
            <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
              请先完成 Agent 清洗后再进入本页。
            </Text>
            <Link
              to="/clean"
              style={{
                display: 'inline-block',
                padding: '8px 24px',
                borderRadius: 8,
                background: '#ea580c',
                color: '#fff',
                fontWeight: 700,
                fontSize: 14,
              }}
            >
              前往 Agent 清洗
            </Link>
          </Empty>
        )}

        {hasData && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 16,
            }}
          >
            {/* Left: Entity list */}
            <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column' }}>
              <div
                style={{
                  fontWeight: 800,
                  marginBottom: 10,
                  color: '#64748b',
                  fontSize: 13,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <span
                  style={{
                    display: 'inline-block',
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: '#f97316',
                  }}
                />
                实体列表
              </div>
              <pre
                style={{
                  flex: 1,
                  margin: 0,
                  minWidth: 0,
                  overflow: 'auto',
                  overflowWrap: 'anywhere',
                  background: '#fff7ed',
                  border: '1px solid #fed7aa',
                  borderRadius: 14,
                  padding: '14px 16px',
                  fontSize: 13,
                  lineHeight: 1.8,
                  whiteSpace: 'pre-wrap',
                  color: '#7c2d12',
                  fontFamily: "'SF Mono', 'Fira Code', 'Cascadia Code', monospace",
                  maxHeight: 480,
                }}
              >
                {entitiesText}
              </pre>
            </div>

            {/* Right: Relation Explorer */}
            <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column' }}>
              <div
                style={{
                  fontWeight: 800,
                  marginBottom: 10,
                  color: '#64748b',
                  fontSize: 13,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <span
                  style={{
                    display: 'inline-block',
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: '#22c55e',
                  }}
                />
                关系浏览
                <span style={{ fontWeight: 400, fontSize: 11, color: '#94a3b8' }}>
                  可筛选 · 可检索
                </span>
              </div>
              <div
                style={{
                  flex: 1,
                  minHeight: 360,
                  maxHeight: 480,
                  border: '1px solid #e2e8f0',
                  borderRadius: 14,
                  overflow: 'hidden',
                  background: '#fafafa',
                }}
              >
                <RelationExplorer entities={entities} relations={relations} />
              </div>
            </div>
          </div>
        )}
      </Card>

      {/* ===== Action Bar ===== */}
      <div
        className="import-actions import-actions--primary"
        aria-label="证据绑定页操作"
        style={{
          background:
            'linear-gradient(135deg, rgba(255,241,242,0.92), rgba(255,255,255,0.88)),' +
            'radial-gradient(circle at 0% 0%, rgba(225,29,72,0.16), transparent 34%)',
          border: '1px solid rgba(225,29,72,0.16)',
        }}
      >
        <div
          className="import-actions__buttons"
          style={{
            gridTemplateColumns: 'minmax(132px, 1fr) minmax(172px, 1fr)',
          }}
        >
          <Link
            to="/clean"
            className="import-completion-rail__button"
            style={{
              background: '#0891b2',
              boxShadow: '0 14px 30px rgba(6,182,212,0.28)',
              textAlign: 'center',
            }}
          >
            上一步：Agent 清洗
          </Link>
          <Link
            to="/dashboard"
            className="import-actions__secondary-link"
            style={{
              border: '1px solid rgba(234,88,12,0.22)',
              color: '#ea580c',
              fontWeight: 800,
            }}
          >
            下一步：分析看板
          </Link>
        </div>
        <div className="import-actions__copy">
          <span style={{ color: '#ea580c' }}>下一步</span>
          <strong>分析看板</strong>
          <p>证据绑定完成后进入分析看板阶段。</p>
        </div>
      </div>
      <StickyNextCTA to="/dashboard" label="分析看板" color="#ea580c" prevTo="/clean" prevLabel="Agent 清洗" />
    </div>
  );
}
