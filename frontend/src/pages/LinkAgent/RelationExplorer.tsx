import { useState, useMemo, useCallback } from 'react';
import { Input, Tag, Tooltip, Badge } from 'antd';
import type { Entity, Relation, RelationType } from '../../../../contracts/generated/types';
import {
  ENTITY_COLORS,
  RELATION_LABELS,
  ENTITY_TYPE_LABELS,
} from '../../components/RelationGraph/graphConfig';

interface RelationExplorerProps {
  entities: Entity[];
  relations: Relation[];
}

type RelationEndpoint =
  | {
      id: string;
      label: string;
      tooltip: string;
      icon: string;
      color: string;
      confidenceLabel: string;
      entity: Entity;
      missing: false;
    }
  | {
      id: string;
      label: string;
      tooltip: string;
      icon: string;
      color: string;
      confidenceLabel: string;
      entity: null;
      missing: true;
    };

const ENTITY_TYPE_ICONS: Record<string, string> = {
  account: '👤',
  group: '👥',
  link: '🔗',
  platform: '🖥',
  tool: '🔧',
  amount: '💰',
  slang: '💬',
  contact: '📞',
};

function resolveEntityLabel(entity: Entity): string {
  return entity.valueMasked.length > 24
    ? entity.valueMasked.slice(0, 22) + '…'
    : entity.valueMasked;
}

function resolveMissingEntityLabel(entityId: string): string {
  return entityId.length > 24 ? entityId.slice(0, 22) + '…' : entityId;
}

export default function RelationExplorer({ entities, relations }: RelationExplorerProps) {
  const [searchText, setSearchText] = useState('');
  const [activeRelationType, setActiveRelationType] = useState<RelationType | 'ALL'>('ALL');
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);

  const entityMap = useMemo(() => {
    const m = new Map<string, Entity>();
    for (const e of entities) m.set(e.id, e);
    return m;
  }, [entities]);

  const relationTypes = useMemo(() => {
    const set = new Set<RelationType>();
    for (const r of relations) set.add(r.relationType);
    return Array.from(set).sort();
  }, [relations]);

  const filteredRelations = useMemo(() => {
    let list = relations;

    if (activeRelationType !== 'ALL') {
      list = list.filter((r) => r.relationType === activeRelationType);
    }

    if (selectedEntityId) {
      list = list.filter(
        (r) => r.sourceEntityId === selectedEntityId || r.targetEntityId === selectedEntityId,
      );
    }

    if (searchText.trim()) {
      const q = searchText.trim().toLowerCase();
      list = list.filter((r) => {
        const src = entityMap.get(r.sourceEntityId);
        const tgt = entityMap.get(r.targetEntityId);
        const srcLabel = src?.valueMasked ?? r.sourceEntityId;
        const tgtLabel = tgt?.valueMasked ?? r.targetEntityId;
        return (
          srcLabel.toLowerCase().includes(q) ||
          tgtLabel.toLowerCase().includes(q)
        );
      });
    }

    return list;
  }, [relations, activeRelationType, selectedEntityId, searchText, entityMap]);

  const filteredCounts = useMemo(() => {
    const counts = new Map<RelationType, number>();
    for (const r of relations) counts.set(r.relationType, (counts.get(r.relationType) ?? 0) + 1);
    return counts;
  }, [relations]);

  const clearFilters = useCallback(() => {
    setSearchText('');
    setActiveRelationType('ALL');
    setSelectedEntityId(null);
  }, []);

  const toggleEntity = useCallback(
    (id: string) => {
      setSelectedEntityId((prev) => (prev === id ? null : id));
    },
    [],
  );

  const resolveEndpoint = useCallback(
    (entityId: string): RelationEndpoint => {
      const entity = entityMap.get(entityId);
      if (!entity) {
        return {
          id: entityId,
          label: resolveMissingEntityLabel(entityId),
          tooltip: `缺失实体 · ${entityId}`,
          icon: '?',
          color: '#94a3b8',
          confidenceLabel: '缺失',
          entity: null,
          missing: true,
        };
      }

      const typeLabel = ENTITY_TYPE_LABELS[entity.type];
      return {
        id: entity.id,
        label: resolveEntityLabel(entity),
        tooltip: `${typeLabel} · 置信度 ${(entity.confidence * 100).toFixed(0)}%`,
        icon: ENTITY_TYPE_ICONS[entity.type] ?? '●',
        color: ENTITY_COLORS[entity.type] ?? '#1677ff',
        confidenceLabel: `${(entity.confidence * 100).toFixed(0)}%`,
        entity,
        missing: false,
      };
    },
    [entityMap],
  );

  const renderEndpointChip = (endpoint: RelationEndpoint) => {
    const isSelected = endpoint.entity ? selectedEntityId === endpoint.entity.id : false;

    return (
      <Tooltip title={endpoint.tooltip}>
        <div
          onClick={endpoint.entity ? () => toggleEntity(endpoint.entity.id) : undefined}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            padding: '3px 10px 3px 6px',
            borderRadius: 20,
            border: `1.5px ${endpoint.missing ? 'dashed' : 'solid'} ${endpoint.color}`,
            background: endpoint.missing ? '#f8fafc' : `${endpoint.color}14`,
            cursor: endpoint.entity ? 'pointer' : 'default',
            transition: 'all 0.12s',
            boxShadow: isSelected ? `0 0 0 2px ${endpoint.color}44` : undefined,
          }}
        >
          <span style={{ fontSize: 13 }}>{endpoint.icon}</span>
          <span
            style={{
              fontSize: 13,
              fontWeight: 700,
              color: endpoint.missing ? '#64748b' : '#1e293b',
              maxWidth: 100,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {endpoint.label}
          </span>
          <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 500 }}>
            {endpoint.confidenceLabel}
          </span>
        </div>
      </Tooltip>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 360 }}>
      {/* Summary bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          padding: '10px 14px',
          borderBottom: '1px solid #f0f0f0',
          flexWrap: 'wrap',
        }}
      >
        <span style={{ fontSize: 12, color: '#94a3b8', fontWeight: 600 }}>
          {relationTypes.length} 种关系 · {relations.length} 条连接
        </span>
        {selectedEntityId && (
          <Tag
            closable
            onClose={() => setSelectedEntityId(null)}
            color="orange"
            style={{ margin: 0 }}
          >
            {resolveEntityLabel(entityMap.get(selectedEntityId)!)}
          </Tag>
        )}
      </div>

      {/* Filters row */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '8px 14px',
          borderBottom: '1px solid #f0f0f0',
          flexWrap: 'wrap',
        }}
      >
        <Tag
          color={activeRelationType === 'ALL' ? 'processing' : 'default'}
          style={{ cursor: 'pointer', margin: 0, userSelect: 'none' }}
          onClick={() => setActiveRelationType('ALL')}
        >
          全部 ({relations.length})
        </Tag>
        {relationTypes.map((rt) => (
          <Tag
            key={rt}
            color={activeRelationType === rt ? 'processing' : 'default'}
            style={{ cursor: 'pointer', margin: 0, userSelect: 'none' }}
            onClick={() => setActiveRelationType((prev) => (prev === rt ? 'ALL' : rt))}
          >
            {RELATION_LABELS[rt]} ({filteredCounts.get(rt) ?? 0})
          </Tag>
        ))}
      </div>

      {/* Search */}
      <div style={{ padding: '8px 14px', borderBottom: '1px solid #f0f0f0' }}>
        <Input
          size="small"
          placeholder="搜索实体…"
          prefix={<span style={{ color: '#94a3b8', fontSize: 14 }}>{'⌕'}</span>}
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          allowClear
          style={{ borderRadius: 8 }}
        />
      </div>

      {/* Relation list */}
      <div
        style={{
          flex: 1,
          overflow: 'auto',
          padding: '8px 10px',
          maxHeight: 360,
        }}
      >
        {filteredRelations.length === 0 ? (
          <div
            style={{
              textAlign: 'center',
              padding: '40px 0',
              color: '#94a3b8',
              fontSize: 13,
            }}
          >
            <span style={{ fontSize: 28, marginBottom: 8, display: 'block', opacity: 0.3 }}>{'🔗'}</span>
            {relations.length === 0 ? '暂无关系数据' : '无匹配关系'}
            {relations.length > 0 && filteredRelations.length === 0 && (
              <span
                style={{ display: 'block', marginTop: 4, color: '#f97316', cursor: 'pointer' }}
                onClick={clearFilters}
              >
                清除筛选
              </span>
            )}
          </div>
        ) : (
          filteredRelations.map((rel) => {
            const src = resolveEndpoint(rel.sourceEntityId);
            const tgt = resolveEndpoint(rel.targetEntityId);
            const isSelected =
              selectedEntityId === src.entity?.id || selectedEntityId === tgt.entity?.id;

            return (
              <div
                key={rel.id}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  padding: '10px 12px',
                  marginBottom: 6,
                  borderRadius: 10,
                  border: isSelected
                    ? '1.5px solid rgba(249,115,22,0.35)'
                    : '1px solid #f0f0f0',
                  background: isSelected
                    ? 'linear-gradient(135deg, rgba(255,247,237,0.7), rgba(255,255,255,0.9))'
                    : '#fafafa',
                  transition: 'all 0.15s',
                  cursor: 'default',
                }}
              >
                {/* Entity chips row */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  {/* Source entity */}
                  {renderEndpointChip(src)}

                  {/* Relation arrow */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 4,
                      flexShrink: 0,
                    }}
                  >
                    <span
                      style={{
                        width: 20,
                        height: 1.5,
                        background: '#d4d4d8',
                        borderRadius: 1,
                      }}
                    />
                    <Tag
                      style={{
                        margin: 0,
                        fontSize: 11,
                        padding: '0 6px',
                        lineHeight: '20px',
                        borderRadius: 6,
                        background: '#f1f5f9',
                        border: '1px solid #e2e8f0',
                        color: '#475569',
                        fontWeight: 600,
                      }}
                    >
                      {RELATION_LABELS[rel.relationType]}
                    </Tag>
                    <span style={{ fontSize: 10, color: '#94a3b8' }}>{'▸'}</span>
                  </div>

                  {/* Target entity */}
                  {renderEndpointChip(tgt)}
                </div>

                {/* Confidence + evidence row */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    paddingLeft: 4,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, flex: 1 }}>
                    <span style={{ fontSize: 10, color: '#94a3b8', whiteSpace: 'nowrap' }}>
                      关联置信度
                    </span>
                    <div
                      style={{
                        flex: 1,
                        maxWidth: 100,
                        height: 4,
                        borderRadius: 2,
                        background: '#f1f5f9',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: `${(rel.confidence * 100).toFixed(0)}%`,
                          height: '100%',
                          borderRadius: 2,
                          background:
                            rel.confidence >= 0.8
                              ? '#22c55e'
                              : rel.confidence >= 0.6
                                ? '#f59e0b'
                                : '#ef4444',
                        }}
                      />
                    </div>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        color:
                          rel.confidence >= 0.8
                            ? '#16a34a'
                            : rel.confidence >= 0.6
                              ? '#d97706'
                              : '#dc2626',
                      }}
                    >
                      {(rel.confidence * 100).toFixed(0)}%
                    </span>
                  </div>
                  {rel.evidenceIds.length > 0 && (
                    <Badge
                      count={rel.evidenceIds.length}
                      size="small"
                      style={{ backgroundColor: '#e2e8f0', color: '#64748b', fontSize: 10 }}
                      title={`${rel.evidenceIds.length} 条证据`}
                    />
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
