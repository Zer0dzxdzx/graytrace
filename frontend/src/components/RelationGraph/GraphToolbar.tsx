import { useEffect, useRef, useState } from 'react';
import { AutoComplete, Checkbox, Input } from 'antd';
import type { EntityType, RelationType } from '../../../../contracts/generated/types';
import { entityTypeLabel } from '../../constants/entities';
import { useGraphStore } from '../../store/graphStore';
import { RelationTag } from '../Marks';
import type { MapModel } from './model';

const RESULT_LIMIT = 20;

function countBy<T extends string>(values: T[]): Array<[value: T, count: number]> {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

/** 日期框里选的是本地日期，筛选时要包含这一整天 */
const dayStart = (day: string) => (day ? new Date(`${day}T00:00:00`).toISOString() : '');
const dayEnd = (day: string) => (day ? new Date(`${day}T23:59:59.999`).toISOString() : '');
function toDay(time: string | undefined): string {
  if (!time) return '';
  const date = new Date(time);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
}

const PANEL_ID = 'graph-filter';

/** 筛选条件，都放在 graphStore 里，图谱照着画。 */
export function GraphFilter({ model }: { model: MapModel }) {
  const { typeFilter, relationFilter, timeRange, toggleTypeFilter, toggleRelationFilter, setTimeRange } = useGraphStore();
  const types = countBy(model.data.entities.map((entity) => entity.type));
  const relationTypes = countBy(model.data.relations.map((relation) => relation.relationType));
  const [start, end] = [toDay(timeRange?.[0]), toDay(timeRange?.[1])];
  const days = (model.data.messageTimes ?? []).map(toDay).sort();
  const [firstDay, lastDay] = [days[0], days[days.length - 1]];
  const setDays = (from: string, to: string) => setTimeRange(from || to ? [dayStart(from), dayEnd(to)] : null);

  return (
    <div id={PANEL_ID} className="graph-filter">
      <fieldset>
        <legend>实体类型</legend>
        {types.map(([type, count]) => (
          <Checkbox key={type} checked={typeFilter.includes(type)} onChange={() => toggleTypeFilter(type as EntityType)}>
            {entityTypeLabel(type)} <small>{count}</small>
          </Checkbox>
        ))}
      </fieldset>
      {relationTypes.length > 0 ? (
        <fieldset>
          <legend>关系类型</legend>
          {relationTypes.map(([type, count]) => (
            <Checkbox key={type} checked={relationFilter.includes(type)} onChange={() => toggleRelationFilter(type as RelationType)}>
              <RelationTag type={type}><small>{count}</small></RelationTag>
            </Checkbox>
          ))}
        </fieldset>
      ) : null}
      {days.length > 0 ? (
        <fieldset>
          <legend>消息时间</legend>
          <label>从 <input type="date" aria-label="开始日期" value={start} min={firstDay} max={end || lastDay} onChange={(event) => setDays(event.target.value, end)} /></label>
          <label>到 <input type="date" aria-label="结束日期" value={end} min={start || firstDay} max={lastDay} onChange={(event) => setDays(start, event.target.value)} /></label>
          <small>{firstDay === lastDay ? `这批消息都在 ${firstDay}` : `这批消息从 ${firstDay} 到 ${lastDay}`}</small>
        </fieldset>
      ) : null}
    </div>
  );
}

interface GraphToolbarProps {
  model: MapModel;
  onPick: (entityId: string) => void;
  filterOpen: boolean;
  onToggleFilter: () => void;
}

/** 搜索框和「筛选」按钮。 */
function GraphToolbar({ model, onPick, filterOpen, onToggleFilter }: GraphToolbarProps) {
  const { typeFilter, relationFilter, timeRange, searchQuery, setSearchQuery } = useGraphStore();
  const [query, setQuery] = useState(searchQuery);
  const search = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  function changeQuery(value: string, delay = 300) {
    setQuery(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSearchQuery(value), delay);
  }
  useEffect(() => () => clearTimeout(timer.current), []);
  // 在别处清除了筛选，输入框也要清空
  useEffect(() => {
    if (searchQuery === '') setQuery('');
  }, [searchQuery]);

  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key !== 'f') return;
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      event.preventDefault();
      search.current?.querySelector('input')?.focus();
    };
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
  }, []);

  const wanted = query.trim().toLowerCase();
  const found = wanted ? [...model.entities.values()].filter((facts) => facts.name.toLowerCase().includes(wanted)) : [];

  function pickResult(entityId: string) {
    clearTimeout(timer.current);
    setQuery('');
    setSearchQuery('');
    onPick(entityId);
  }

  const active = typeFilter.length + relationFilter.length + (timeRange ? 1 : 0);

  return (
    <div className="graph-tools">
      <div ref={search} className="graph-search">
        <AutoComplete
          value={query}
          onChange={(value: string, option) => {
            // 选中一项时也会触发 onChange，那时 value 是实体的 id，不是输入的字
            if (!option || !('key' in option)) changeQuery(value);
          }}
          onSelect={pickResult}
          notFoundContent={wanted ? '未找到' : null}
          options={found.slice(0, RESULT_LIMIT).map((facts) => ({
            value: facts.id,
            key: facts.id,
            label: (
              <span className="graph-result">
                <b>{facts.name}</b>
                <small>{facts.typeLabel}</small>
              </span>
            ),
          }))}
        >
          <Input allowClear placeholder="搜索实体..." aria-label="搜索实体" />
        </AutoComplete>
      </div>
      <button type="button" className="wb-btn" aria-expanded={filterOpen} aria-controls={filterOpen ? PANEL_ID : undefined} onClick={onToggleFilter}>
        {active > 0 ? `筛选 ${active}` : '筛选'}
      </button>
    </div>
  );
}

export default GraphToolbar;
