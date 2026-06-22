import { useState, useEffect, useRef, useMemo } from 'react';
import { AutoComplete, Checkbox, DatePicker, Input, Select, Switch, Tag, Typography } from 'antd';
import type { Entity, EntityType, RelationType } from '../../../../contracts/generated/types';
import { useGraphStore } from '../../store/graphStore';
import { RELATION_LABELS, ENTITY_TYPE_LABELS } from './graphConfig';

const { RangePicker } = DatePicker;

interface GraphToolbarProps {
  entities: Entity[];
  nodeCount: number;
  edgeCount: number;
}

function GraphToolbar({ entities, nodeCount, edgeCount }: GraphToolbarProps) {
  const {
    typeFilter,
    relationFilter,
    clusterEnabled,
    timeRange,
    setSearchQuery,
    selectEntity,
    toggleTypeFilter,
    toggleRelationFilter,
    toggleCluster,
    setTimeRange,
  } = useGraphStore();

  const [rangeKey, setRangeKey] = useState(0);

  // Reset RangePicker key when timeRange cleared externally (e.g. clearFilters)
  useEffect(() => {
    if (timeRange === null) {
      setRangeKey((k) => k + 1);
    }
  }, [timeRange]);

  const [localQuery, setLocalQuery] = useState('');
  const searchWrapperRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>();

  const handleSearchChange = (value: string) => {
    setLocalQuery(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setSearchQuery(value);
    }, 300);
  };

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const matchedEntities = useMemo(() => {
    if (!localQuery.trim()) return [];
    const q = localQuery.toLowerCase();
    return entities
      .filter((e) => e.valueMasked.toLowerCase().includes(q))
      .slice(0, 20);
  }, [localQuery, entities]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        const tag = (e.target as HTMLElement)?.tagName;
        const editable = (e.target as HTMLElement)?.contentEditable === 'true';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || editable) return;
        e.preventDefault();
        const input = searchWrapperRef.current?.querySelector('input');
        input?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleSelectResult = (value: string) => {
    const entity = entities.find((e) => e.valueMasked === value);
    if (entity) {
      selectEntity(entity.id);
      setLocalQuery('');
      if (debounceRef.current) clearTimeout(debounceRef.current);
      setSearchQuery('');
    }
  };

  const autoCompleteOptions = matchedEntities.map((e) => ({
    value: e.valueMasked,
    label: (
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span>{e.valueMasked}</span>
        <Tag style={{ marginLeft: 8 }}>{ENTITY_TYPE_LABELS[e.type]}</Tag>
      </div>
    ),
    key: e.id,
  }));

  const entityTypeOptions = (Object.keys(ENTITY_TYPE_LABELS) as EntityType[]).map((value) => ({
    value,
    label: ENTITY_TYPE_LABELS[value],
  }));

  const relationCheckboxOptions = (Object.keys(RELATION_LABELS) as RelationType[]).map((value) => ({
    value,
    label: RELATION_LABELS[value],
  }));

  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
      padding: '10px 0',
      marginBottom: 16,
      borderBottom: '1px solid #f0f0f0',
    }}>
      {/* Search */}
      <div ref={searchWrapperRef}>
        <AutoComplete
          value={localQuery}
          onChange={handleSearchChange}
          options={autoCompleteOptions}
          onSelect={handleSelectResult}
          notFoundContent={localQuery.trim() ? '未找到' : null}
          style={{ width: 240 }}
        >
          <Input
            placeholder="搜索实体..."
            allowClear
            prefix={
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#bfbfbf" strokeWidth="2" strokeLinecap="round">
                <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
              </svg>
            }
          />
        </AutoComplete>
      </div>

      {/* Separator */}
      <span style={{ width: 1, height: 20, background: '#e8e8e8', flexShrink: 0 }} />

      {/* Time filter */}
      <RangePicker
        key={rangeKey}
        size="small"
        allowClear
        placeholder={['开始日期', '结束日期']}
        style={{ width: 220 }}
        onChange={(dates) => {
          if (dates && dates[0] && dates[1]) {
            setTimeRange([dates[0].toISOString(), dates[1].toISOString()]);
          } else {
            setTimeRange(null);
          }
        }}
      />

      {/* Entity type filter */}
      <Select
        mode="multiple"
        placeholder="实体类型"
        value={typeFilter}
        onSelect={(value) => toggleTypeFilter(value as EntityType)}
        onDeselect={(value) => toggleTypeFilter(value as EntityType)}
        onClear={() => {
          typeFilter.forEach((t) => toggleTypeFilter(t));
        }}
        options={entityTypeOptions}
        style={{ minWidth: 130 }}
        maxTagCount="responsive"
        allowClear
        size="small"
      />

      {/* Cluster toggle */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, paddingLeft: 4 }}>
        <Switch checked={clusterEnabled} onChange={toggleCluster} size="small" />
        <Typography.Text style={{ fontSize: 13 }}>聚类</Typography.Text>
      </div>

      {/* Separator */}
      <span style={{ width: 1, height: 20, background: '#e8e8e8', flexShrink: 0 }} />

      {/* Relation type filter — Checkbox */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <Typography.Text style={{ fontSize: 12, color: '#888', whiteSpace: 'nowrap' }}>关系:</Typography.Text>
        <Checkbox.Group
          options={relationCheckboxOptions}
          value={relationFilter}
          onChange={(values) => {
            const vals = values as RelationType[];
            // Sync with store: add missing, remove stale
            const current = new Set(relationFilter);
            const next = new Set(vals);
            for (const r of relationFilter) {
              if (!next.has(r)) toggleRelationFilter(r);
            }
            for (const v of vals) {
              if (!current.has(v)) toggleRelationFilter(v);
            }
          }}
          style={{ fontSize: 12 }}
        />
      </div>

      {/* Stats — right aligned */}
      <Typography.Text type="secondary" style={{
        marginLeft: 'auto', whiteSpace: 'nowrap',
        fontFamily: "'JetBrains Mono', 'Cascadia Code', 'Consolas', monospace",
        fontVariantNumeric: 'tabular-nums', fontSize: 12,
      }}>
        {nodeCount} 节点 · {edgeCount} 边
      </Typography.Text>
    </div>
  );
}

export default GraphToolbar;
