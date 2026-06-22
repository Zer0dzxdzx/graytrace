import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Card, Tag, Typography, Empty, Spin } from 'antd';
import { useAnalysisStore } from '../../store/analysisStore';
import StickyNextCTA from '../../components/StickyNextCTA';
import CleanDiff from './CleanDiff';

const { Text, Title } = Typography;

const HERO_FLOW_STEPS = ['输入情报', 'Agent 清洗', '证据绑定', '风险研判'];

const CAPABILITIES = [
  {
    label: 'URL 脱敏',
    keywords: ['http/https', '短链接', 'IP 地址'],
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
      </svg>
    ),
  },
  {
    label: '账号脱敏',
    keywords: ['手机号', '邮箱', 'QQ/微信'],
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
        <circle cx="12" cy="16" r="1" fill="currentColor" />
      </svg>
    ),
  },
  {
    label: '去重去噪',
    keywords: ['重复消息', '系统提示', '空白行'],
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
      </svg>
    ),
  },
];

const PipelineEntryIcon = (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <ellipse cx="12" cy="5" rx="9" ry="3" />
    <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
    <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
  </svg>
);

const PipelineExitIcon = (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

const BATCH_PREVIEW_LIMIT = 5;

interface CleanGovernanceMetrics {
  cleanIntels: number | null;
  exactDuplicates: number | null;
  nearDuplicates: number | null;
  piiFlags: number | null;
}

function parseCleanSummary(summary: string | undefined): Partial<CleanGovernanceMetrics> {
  if (!summary) return {};
  return summary.split(',').reduce<Partial<CleanGovernanceMetrics>>((acc, part) => {
    const [rawKey, rawValue, ...extraParts] = part.trim().split('=');
    if (!rawKey || rawValue === undefined || extraParts.length > 0) return acc;
    const key = rawKey.trim();
    const valueText = rawValue.trim();
    if (!/^\d+$/.test(valueText)) return acc;
    const value = Number(valueText);
    if (key === 'cleanIntels') acc.cleanIntels = value;
    if (key === 'exactDuplicates') acc.exactDuplicates = value;
    if (key === 'nearDuplicates') acc.nearDuplicates = value;
    if (key === 'piiFlags') acc.piiFlags = value;
    return acc;
  }, {});
}

function formatMetricValue(value: number | null, suffix: string): string {
  return value === null ? '--' : `${value} ${suffix}`;
}

function useComparisonTexts() {
  const lastInput = useAnalysisStore((s) => s.lastInput);
  const lastResult = useAnalysisStore((s) => s.lastResult);

  if (!lastInput || lastInput.length === 0 || !lastResult || lastResult.cleanIntels.length === 0) {
    return { raw: '', clean: '', hasData: false, shouldPreview: false, metrics: null, previewLabel: null };
  }

  const shouldPreview = lastInput.length > BATCH_PREVIEW_LIMIT;
  const rawItems = lastInput.map((item) => item.content);
  const cleanItems = lastResult.cleanIntels.map((ci) => ci.cleanTextMasked);
  const raw = rawItems.slice(0, BATCH_PREVIEW_LIMIT).join('\n\n---\n\n');
  const clean = cleanItems.slice(0, BATCH_PREVIEW_LIMIT).join('\n\n---\n\n');
  const cleanStep = lastResult.agentSteps.find((step) => step.agentName === 'compliance_clean');
  const summaryMetrics = parseCleanSummary(cleanStep?.outputSummary);
  const metrics: CleanGovernanceMetrics = {
    cleanIntels: summaryMetrics.cleanIntels ?? lastResult.cleanIntels.length,
    exactDuplicates: summaryMetrics.exactDuplicates ?? null,
    nearDuplicates: summaryMetrics.nearDuplicates ?? null,
    piiFlags: summaryMetrics.piiFlags ?? lastResult.cleanIntels.flatMap((item) => item.piiFlags).length,
  };
  const previewLabel = shouldPreview
    ? `批量预览：仅展示前 ${BATCH_PREVIEW_LIMIT} / ${lastInput.length} 条`
    : null;

  return { raw, clean, hasData: true, shouldPreview, metrics, previewLabel };
}

export default function CleanAgentPage() {
  const lastInput = useAnalysisStore((s) => s.lastInput);
  const lastResult = useAnalysisStore((s) => s.lastResult);
  const { raw, hasData, shouldPreview, metrics, previewLabel } = useComparisonTexts();

  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setMounted(true), 300);
    return () => clearTimeout(t);
  }, []);

  const showLoading = !mounted && !hasData;
  const showEmpty = mounted && !hasData;

  return (
    <div className="import-stage">
      {/* ===== Hero ===== */}
      <section
        className="import-hero"
        style={{
          background:
            'radial-gradient(circle at 14% 18%, rgba(6,182,212,0.18), transparent 30%),' +
            'radial-gradient(circle at 84% 24%, rgba(34,211,238,0.16), transparent 28%),' +
            'linear-gradient(135deg, rgba(255,255,255,0.94), rgba(236,254,255,0.84))',
          border: '1px solid rgba(6,182,212,0.1)',
        }}
      >
        <div className="import-hero__content">
          <Tag
            className="import-hero__eyebrow"
            style={{
              border: '1px solid rgba(6,182,212,0.18)',
              background: 'rgba(6,182,212,0.08)',
              color: '#0e7490',
            }}
          >
            第二步 · Agent 清洗
          </Tag>
          <Title level={1} className="import-hero__title">
            合规脱敏引擎
          </Title>
          <p className="import-hero__subtitle">
            纯本地正则匹配，不调 LLM。脱敏 URL、邮箱、手机号、社交账号、群号等 PII。
          </p>
          <div className="import-hero__flow" aria-label="情报分析链路">
            {HERO_FLOW_STEPS.map((step) => (
              <span
                key={step}
                style={
                  step === 'Agent 清洗'
                    ? {
                        background: 'rgba(6,182,212,0.12)',
                        border: '1px solid rgba(6,182,212,0.3)',
                        color: '#0e7490',
                        boxShadow: '0 10px 28px rgba(6,182,212,0.14)',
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
          <span className="import-hero__orb" style={{ top: 22, right: 56, background: '#0891b2' }} />
          <span className="import-hero__orb" style={{ top: 78, right: 132, background: '#22d3ee' }} />
          <div className="import-hero__metric">
            <strong>13</strong>
            <span>PII 规则</span>
          </div>
          <div className="import-hero__metric">
            <strong>0</strong>
            <span>LLM 调用</span>
          </div>
        </div>
      </section>

      {/* ===== Workspace Card 01: Pipeline ===== */}
      <Card className="import-ingest-card p2i-premium-card" styles={{ body: { padding: '20px 24px 24px' } }}>
        <div className="import-panel-heading">
          <span style={{ background: 'rgba(6,182,212,0.1)', color: '#0891b2' }}>01</span>
          <div>
            <Title level={4} style={{ margin: 0 }}>
              Agent 核心能力
            </Title>
            <Text type="secondary">纯正则匹配 · 无 LLM 调用 · 顺序执行</Text>
          </div>
        </div>

        <div className="clean-pipeline-flow">
          {/* Entry */}
          <div className="clean-pipeline-node clean-pipeline-node--entry">
            <div className="clean-pipeline-node__icon">{PipelineEntryIcon}</div>
            <span className="clean-pipeline-node__label">原始情报</span>
          </div>

          <div className="clean-pipeline-connector">
            <div className="clean-pipeline-connector__line" />
            <div className="clean-pipeline-connector__dot" />
          </div>

          {/* Steps */}
          {CAPABILITIES.map((cap, i) => (
            <div key={cap.label} style={{ display: 'flex', alignItems: 'center', gap: 0 }}>
              <div className="clean-pipeline-step">
                <div className="clean-pipeline-step__icon">{cap.icon}</div>
                <div className="clean-pipeline-step__title">{cap.label}</div>
                <div className="clean-pipeline-step__tags">
                  {cap.keywords.map((kw) => (
                    <span key={kw} className="clean-pipeline-step__tag">{kw}</span>
                  ))}
                </div>
              </div>
              {i < CAPABILITIES.length - 1 && (
                <div className="clean-pipeline-connector">
                  <div className="clean-pipeline-connector__line" />
                  <div className="clean-pipeline-connector__dot" />
                </div>
              )}
            </div>
          ))}

          <div className="clean-pipeline-connector">
            <div className="clean-pipeline-connector__line" />
            <div className="clean-pipeline-connector__dot clean-pipeline-connector__dot--alt" />
          </div>

          {/* Exit */}
          <div className="clean-pipeline-node clean-pipeline-node--exit">
            <div className="clean-pipeline-node__icon">{PipelineExitIcon}</div>
            <span className="clean-pipeline-node__label">清洗输出</span>
          </div>
        </div>
      </Card>

      {/* ===== Workspace Card 02: Metrics ===== */}
      {metrics ? (
        <Card className="import-ingest-card p2i-premium-card">
          <div className="import-panel-heading">
            <span style={{ background: 'rgba(6,182,212,0.1)', color: '#0891b2' }}>02</span>
            <div>
              <Title level={4} style={{ margin: 0 }}>
                清洗治理指标
              </Title>
              <Text type="secondary">从 compliance_clean 执行摘要读取，展示真实去重与脱敏治理结果。</Text>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 12 }}>
            {[
              { label: '保留样本', value: formatMetricValue(metrics.cleanIntels, '条'), desc: '进入后续分析的清洗文本' },
              { label: '精确重复', value: formatMetricValue(metrics.exactDuplicates, '条精确重复'), desc: '脱敏后完全一致的样本' },
              { label: '近重复识别', value: formatMetricValue(metrics.nearDuplicates, '条近似话术'), desc: 'SimHash 识别的重复话术' },
              { label: 'PII 命中', value: formatMetricValue(metrics.piiFlags, '个敏感标识'), desc: 'URL、账号、手机号等命中数' },
            ].map((item) => (
              <div
                key={item.label}
                style={{
                  minHeight: 112,
                  padding: '16px 18px',
                  borderRadius: 14,
                  background: '#f8fafc',
                  border: '1px solid rgba(6,182,212,0.12)',
                }}
              >
                <Text type="secondary" style={{ fontSize: 12, fontWeight: 700 }}>
                  {item.label}
                </Text>
                <div style={{ marginTop: 8, color: '#0f172a', fontSize: 20, fontWeight: 900 }}>
                  {item.value}
                </div>
                <p style={{ margin: '8px 0 0', color: '#64748b', fontSize: 12, lineHeight: 1.5 }}>
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {/* ===== Workspace Card 03: Diff ===== */}
      <Card className="import-ingest-card p2i-premium-card">
        <div className="import-panel-heading">
          <span style={{ background: 'rgba(6,182,212,0.1)', color: '#0891b2' }}>{metrics ? '03' : '02'}</span>
          <div>
            <Title level={4} style={{ margin: 0 }}>
              输入 → 输出 Diff
            </Title>
            <Text type="secondary">
              {hasData
                ? '逐行对比原始情报与脱敏结果，差异一目了然。'
                : '运行分析后展示逐行脱敏对比，差异一目了然。'}
            </Text>
          </div>
        </div>

        {previewLabel && (
          <Tag color="cyan" style={{ marginBottom: 12 }}>
            {previewLabel}
          </Tag>
        )}

        {showLoading && (
          <div style={{ textAlign: 'center', padding: '60px 0' }}>
            <Spin size="large" />
            <div style={{ color: '#94a3b8', fontSize: 13, marginTop: 16 }}>正在加载分析结果...</div>
          </div>
        )}

        {showEmpty && (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="暂无情报数据"
            style={{ padding: '60px 0' }}
          >
            <Link
              to="/import"
              style={{
                display: 'inline-block',
                marginTop: 12,
                padding: '8px 24px',
                borderRadius: 8,
                background: '#0891b2',
                color: '#fff',
                fontWeight: 700,
                fontSize: 14,
              }}
            >
              前往导入情报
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
            {/* Left: Raw text */}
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
                <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: '#ef4444' }} />
                原始文本
              </div>
              <pre
                style={{
                  flex: 1,
                  margin: 0,
                  minWidth: 0,
                  overflow: 'auto',
                  overflowWrap: 'anywhere',
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  borderRadius: 14,
                  padding: '14px 16px',
                  fontSize: 13,
                  lineHeight: 1.8,
                  whiteSpace: 'pre-wrap',
                  color: '#7f1d1d',
                  fontFamily: "'SF Mono', 'Fira Code', 'Cascadia Code', monospace",
                  maxHeight: 560,
                }}
              >
                {raw}
              </pre>
            </div>

            {/* Right: Unified diff */}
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
                <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: '#22c55e' }} />
                脱敏后
              </div>
              <div
                style={{
                  flex: 1,
                  border: '1px solid #e2e8f0',
                  borderRadius: 14,
                  overflow: 'hidden',
                  maxHeight: 560,
                  background: '#f8fafc',
                }}
              >
                <div
                  style={{
                    position: 'sticky',
                    top: 0,
                    zIndex: 2,
                    background: '#f1f5f9',
                    borderBottom: '1px solid #e2e8f0',
                    padding: '8px 16px',
                    fontSize: 12,
                    fontWeight: 700,
                    color: '#64748b',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                  }}
                >
                  <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: '#6366f1' }} />
                  逐行 Diff
                  <span style={{ fontWeight: 400, fontSize: 12, color: '#94a3b8' }}>
                    <span style={{ color: '#dc2626' }}>— 删除</span> / <span style={{ color: '#16a34a' }}>+ 新增</span>
                  </span>
                </div>
                <div style={{ maxHeight: 520, overflowY: 'auto' }}>
                  <CleanDiff
                    rawInputs={shouldPreview ? lastInput!.slice(0, BATCH_PREVIEW_LIMIT) : lastInput!}
                    cleanIntels={shouldPreview ? lastResult!.cleanIntels.slice(0, BATCH_PREVIEW_LIMIT) : lastResult!.cleanIntels}
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </Card>

      {/* ===== Action Bar ===== */}
      <div
        className="import-actions import-actions--primary"
        aria-label="清洗页操作"
        style={{
          background:
            'linear-gradient(135deg, rgba(236,254,255,0.92), rgba(255,255,255,0.88)),' +
            'radial-gradient(circle at 0% 0%, rgba(6,182,212,0.16), transparent 34%)',
          border: '1px solid rgba(6,182,212,0.16)',
        }}
      >
        <div
          className="import-actions__buttons"
          style={{
            gridTemplateColumns: 'minmax(132px, 1fr) minmax(172px, 1fr)',
          }}
        >
          <Link
            to="/import"
            className="import-completion-rail__button"
            style={{
              background: '#0891b2',
              boxShadow: '0 14px 30px rgba(8,145,178,0.28)',
              textAlign: 'center',
            }}
          >
            上一步：输入情报
          </Link>
          <Link
            to="/link"
            className="import-actions__secondary-link"
            style={{
              border: '1px solid rgba(6,182,212,0.22)',
              color: '#0891b2',
              fontWeight: 800,
            }}
          >
            下一步：证据绑定
          </Link>
        </div>
        <div className="import-actions__copy">
          <span style={{ color: '#0891b2' }}>下一步</span>
          <strong>证据绑定</strong>
          <p>清洗完成后进入证据绑定阶段。</p>
        </div>
      </div>
      <StickyNextCTA to="/link" label="证据绑定" color="#0891b2" prevTo="/import" prevLabel="输入情报" />
    </div>
  );
}
