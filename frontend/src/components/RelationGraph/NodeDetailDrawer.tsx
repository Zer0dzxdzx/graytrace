import { useMemo } from 'react';
import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { Button, Drawer, Switch, Tag, Tooltip, Typography } from 'antd';
import type { Entity, EntityType, EvidenceItem } from '../../../../contracts/generated/types';
import { ENTITY_COLORS, ENTITY_TYPE_LABELS } from './graphConfig';
import { useGraphStore } from '../../store/graphStore';
import { getFeatureSignal } from '../../utils/featureSignals';

interface NodeDetailDrawerProps {
  entity: Entity | null;
  evidenceMap: Map<string, EvidenceItem>;
  reportId?: string;
  open: boolean;
  onClose: () => void;
}

// Signal flags derived from entity type for decision chain
const TYPE_SIGNALS: Record<EntityType, { has_channel: boolean; has_contact: boolean; has_payment: boolean; has_link: boolean; has_script: boolean }> = {
  account:  { has_channel: true,  has_contact: true,  has_payment: false, has_link: false, has_script: false },
  contact:  { has_channel: false, has_contact: true,  has_payment: false, has_link: false, has_script: false },
  link:     { has_channel: false, has_contact: false, has_payment: false, has_link: true,  has_script: false },
  slang:    { has_channel: false, has_contact: false, has_payment: false, has_link: false, has_script: true  },
  group:    { has_channel: true,  has_contact: false, has_payment: false, has_link: false, has_script: false },
  platform: { has_channel: false, has_contact: false, has_payment: false, has_link: true,  has_script: false },
  tool:     { has_channel: false, has_contact: false, has_payment: true,  has_link: false, has_script: false },
  amount:   { has_channel: false, has_contact: false, has_payment: true,  has_link: false, has_script: false },
};

function deriveSignalSummary(entity: Entity): { label: string; active: number; total: number; details: Array<{ name: string; hit: boolean }> } {
  const signals = TYPE_SIGNALS[entity.type];
  const details = [
    { name: '渠道特征 (has_channel)', hit: signals.has_channel },
    { name: '联系方式 (has_contact)', hit: signals.has_contact },
    { name: '支付/工具 (has_payment)', hit: signals.has_payment },
    { name: '链接模式 (has_link)', hit: signals.has_link },
    { name: '话术指纹 (has_script)', hit: signals.has_script },
  ];
  const active = details.filter((d) => d.hit).length;
  const riskLabel = active >= 3 ? '高信号密度' : active >= 2 ? '中等信号密度' : '低信号密度';
  return { label: riskLabel, active, total: details.length, details };
}

function deriveRiskDerivation(entity: Entity): Array<{ signal: string; result: string }> {
  const type = entity.type;
  const rules: Array<{ signal: string; result: string }> = [];

  rules.push({ signal: '实体分类', result: `${ENTITY_TYPE_LABELS[type] ?? type} 类型` });

  if (['account', 'contact', 'link'].includes(type)) {
    rules.push({ signal: '可溯源主体', result: `已关联 ${entity.evidenceIds.length} 条证据 → 可定位` });
  }

  if (entity.confidence >= 0.9) {
    rules.push({ signal: '置信度 ≥ 0.9', result: '正则强命中 + 多源交叉验证 → 高置信' });
  } else if (entity.confidence >= 0.7) {
    rules.push({ signal: '0.7 ≤ 置信度 < 0.9', result: '规则命中 ≥ 1 项，信号有效 → 中等置信' });
  } else {
    rules.push({ signal: '置信度 < 0.7', result: '单一来源或弱信号 → 低置信' });
  }

  return rules;
}

const STEP_CIRCLE: CSSProperties = {
  display: 'inline-flex', width: 20, height: 20, borderRadius: '50%',
  color: '#fff', fontSize: 11, fontWeight: 800,
  alignItems: 'center', justifyContent: 'center',
};

function StepCircle({ n, color }: { n: number; color: string }) {
  return <span style={{ ...STEP_CIRCLE, background: color }}>{n}</span>;
}

export default function NodeDetailDrawer({
  entity,
  evidenceMap,
  reportId,
  open,
  onClose,
}: NodeDetailDrawerProps) {
  const selectEntity = useGraphStore((s) => s.selectEntity);
  const pinnedEntityIds = useGraphStore((s) => s.pinnedEntityIds);
  const togglePin = useGraphStore((s) => s.togglePin);

  const pinLabel = entity ? pinnedEntityIds.includes(entity.id) : false;
  const featureSignal = entity ? getFeatureSignal(entity) : null;
  const signalSummary = entity ? deriveSignalSummary(entity) : null;
  const riskDerivation = entity ? deriveRiskDerivation(entity) : null;

  const evidenceItems = useMemo(() => {
    if (!entity) return [];
    return entity.evidenceIds
      .map((evId) => evidenceMap.get(evId))
      .filter((ev): ev is EvidenceItem => ev != null);
  }, [entity, evidenceMap]);

  const handlePinChange = (checked: boolean) => {
    if (!entity) return;
    const currentlyPinned = pinnedEntityIds.includes(entity.id);
    if (checked !== currentlyPinned) {
      togglePin(entity.id);
    }
  };

  return (
    <Drawer title="实体详情" open={open} onClose={onClose} width={520}>
      {entity && (
        <div>
          {/* ── Entity identity ── */}
          <p>
            <Tag color={ENTITY_COLORS[entity.type]}>{ENTITY_TYPE_LABELS[entity.type] ?? entity.type}</Tag>
            {featureSignal && (
              <Tooltip title={featureSignal.description} trigger={['hover', 'focus']}>
                <Tag
                  aria-label={`标识特征：${featureSignal.label}，${featureSignal.description}`}
                  color={featureSignal.color}
                  style={{ cursor: 'help' }}
                  tabIndex={0}
                >
                  标识特征: {featureSignal.label}
                </Tag>
              </Tooltip>
            )}
            <strong> {entity.valueMasked}</strong>
          </p>

          {/* Confidence bar */}
          <p style={{ color: '#888', marginBottom: 4 }}>
            置信度
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginLeft: 8 }}>
              <span style={{
                display: 'inline-block', width: 100, height: 6,
                background: '#f0f0f0', borderRadius: 3, overflow: 'hidden', verticalAlign: 'middle',
              }}>
                <span style={{
                  display: 'block',
                  width: `${Math.round(entity.confidence * 100)}%`,
                  height: '100%',
                  background: ENTITY_COLORS[entity.type],
                  borderRadius: 3,
                  transition: 'width 0.4s ease',
                }} />
              </span>
              <strong>{Math.round(entity.confidence * 100)}%</strong>
            </span>
          </p>

          <p style={{
            color: '#aaa', fontFamily: "'JetBrains Mono', 'Cascadia Code', 'Consolas', monospace", fontSize: 12,
          }}>
            {entity.id}
          </p>

          <div style={{ display: 'flex', gap: 12, marginTop: 12 }}>
            <Button size="small" onClick={() => selectEntity(entity.id)}>
              聚焦此节点
            </Button>
            <Typography.Text style={{ fontSize: 12, color: '#888', lineHeight: '24px' }}>
              固定标签 <Switch size="small" checked={pinLabel} onChange={handlePinChange} />
            </Typography.Text>
          </div>

          {/* ══════ 决策链路 ══════ */}
          <h4 style={{ marginTop: 24, marginBottom: 12, color: '#0f172a', fontSize: 14 }}>
            决策链路
          </h4>

          <div style={{
            background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 12,
            padding: 16, marginBottom: 16,
          }}>
            {/* Step 1: Regex hits */}
            <div style={{ marginBottom: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <StepCircle n={1} color="#6366f1" />
                <Typography.Text strong style={{ fontSize: 13 }}>正则命中</Typography.Text>
              </div>
              <div style={{ paddingLeft: 28 }}>
                {evidenceItems.length === 0 && (
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>无直接正则命中记录</Typography.Text>
                )}
                {evidenceItems.slice(0, 3).map((ev) => (
                  <div key={ev.id} style={{
                    background: '#fff', borderLeft: '3px solid #6366f1', borderRadius: '0 6px 6px 0',
                    padding: '6px 10px', marginBottom: 6, fontSize: 12, color: '#475569',
                  }}>
                    <code style={{ fontSize: 11, background: '#f1f5f9', padding: '1px 4px', borderRadius: 3 }}>
                      {ev.evidenceType}
                    </code>
                    {' '}...{ev.quoteMasked}...
                  </div>
                ))}
                {evidenceItems.length > 3 && (
                  <Typography.Text type="secondary" style={{ fontSize: 11 }}>+{evidenceItems.length - 3} 条更多命中</Typography.Text>
                )}
              </div>
            </div>

            {/* Step 2: Signal scores */}
            <div style={{ marginBottom: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <StepCircle n={2} color="#f59e0b" />
                <Typography.Text strong style={{ fontSize: 13 }}>信号评分</Typography.Text>
                {signalSummary && (
                  <Tag color={signalSummary.active >= 3 ? 'red' : signalSummary.active >= 2 ? 'orange' : 'default'} style={{ marginLeft: 4, fontSize: 10, lineHeight: '16px' }}>
                    {signalSummary.label} ({signalSummary.active}/{signalSummary.total})
                  </Tag>
                )}
              </div>
              {signalSummary && (
                <div style={{ paddingLeft: 28 }}>
                  {signalSummary.details.map((d) => (
                    <div key={d.name} style={{
                      display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3,
                      fontSize: 12, color: d.hit ? '#0f172a' : '#94a3b8',
                    }}>
                      <span style={{
                        display: 'inline-block', width: 8, height: 8, borderRadius: '50%',
                        background: d.hit ? '#22c55e' : '#e2e8f0',
                      }} />
                      {d.name}
                      {d.hit ? <Tag color="success" style={{ fontSize: 10, lineHeight: '16px', marginLeft: 4 }}>命中</Tag> : null}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Step 3: Risk derivation */}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <StepCircle n={3} color="#ef4444" />
                <Typography.Text strong style={{ fontSize: 13 }}>风险推导</Typography.Text>
              </div>
              {riskDerivation && (
                <div style={{ paddingLeft: 28 }}>
                  {riskDerivation.map((rule, idx) => (
                    <div key={idx} style={{
                      display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 4,
                      fontSize: 12, lineHeight: 1.6,
                    }}>
                      <span style={{ color: '#94a3b8', flexShrink: 0 }}>→</span>
                      <span>
                        <span style={{ color: '#64748b', fontWeight: 600 }}>{rule.signal}: </span>
                        <span style={{ color: '#475569' }}>{rule.result}</span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* ══════ 关联证据 ══════ */}
          <h4 style={{ marginTop: 16, color: '#0f172a', fontSize: 14 }}>
            关联证据 ({evidenceItems.length})
          </h4>
          {evidenceItems.length === 0 && <p style={{ color: '#888' }}>无关联证据</p>}
          {evidenceItems.map((evidence) => (
            <div
              key={evidence.id}
              style={{
                background: '#fafafa',
                borderLeft: `3px solid ${ENTITY_COLORS[entity.type]}`,
                padding: '8px 12px',
                margin: '8px 0',
                borderRadius: '0 4px 4px 0',
              }}>
              <p style={{ fontSize: 13, color: '#666', margin: 0 }}>
                ...{evidence.quoteMasked}...
              </p>
              <p style={{ fontSize: 12, color: '#999', margin: '4px 0 0' }}>
                类型: {evidence.evidenceType} | 来源: {evidence.sourceIntelId}
              </p>
              <p style={{ fontSize: 11, color: '#bbb', margin: '2px 0 0' }}>
                时间: {new Date(evidence.createdAt).toLocaleString('zh-CN')}
              </p>
            </div>
          ))}

          {reportId && (
            <div style={{ marginTop: 20, textAlign: 'center' }}>
              <Link to={`/report/${reportId}${entity ? `#entity-${entity.id}` : ''}`}>
                <Button type="primary" ghost>
                  在对抗方案中查看 →
                </Button>
              </Link>
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}
