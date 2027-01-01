import { useMemo, useState } from 'react';
import { Input, Select } from 'antd';
import type { RiskLevel } from '../../../../contracts/generated/types';
import { Confidence, RelationTag, RiskLevelTag } from '../../components/Marks';
import { LEVEL_RANK, sourceList, type EntityFacts, type MapModel } from '../../components/RelationGraph/model';
import Section from '../../components/Section';
import { RISK_LEVEL_META } from '../../constants/colors';

const LIMIT = 8;
const LEVELS: RiskLevel[] = ['high', 'medium', 'low'];

type SortKey = 'risk' | 'relations' | 'confidence';
type Scope = 'all' | RiskLevel | 'alone';

const SORT_LABELS: Record<SortKey, string> = { risk: '风险', relations: '关系', confidence: '置信度' };
const SORT_VALUES: Record<SortKey, (facts: EntityFacts) => number> = {
  risk: (facts) => (facts.risk ? LEVEL_RANK[facts.risk] ?? 0 : 0),
  relations: (facts) => facts.relations.length,
  confidence: (facts) => facts.entity?.confidence ?? 0,
};

const inScope = (facts: EntityFacts, scope: Scope) =>
  scope === 'all' || (scope === 'alone' ? facts.relations.length === 0 : facts.risk === scope);

/** 这个实体有哪几种关系，每种几条 */
function RelationCell({ facts }: { facts: EntityFacts }) {
  const counts = new Map<string, number>();
  for (const { relationType } of facts.relations) counts.set(relationType, (counts.get(relationType) ?? 0) + 1);
  if (counts.size === 0) return <span className="dash-none">没有</span>;
  return <>{[...counts].map(([type, count]) => <RelationTag key={type} type={type}>{count}</RelationTag>)}</>;
}

interface EntityTableProps {
  model: MapModel;
  pickedId: string | null;
  onPick: (id: string) => void;
}

/** 全部实体。默认按风险从高到低，同级的再看置信度和关系数。 */
function EntityTable({ model, pickedId, onPick }: EntityTableProps) {
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const [sort, setSort] = useState<{ key: SortKey; up: boolean }>({ key: 'risk', up: false });
  const [expanded, setExpanded] = useState(false);

  const all = useMemo(() => [...model.entities.values()].filter((facts) => facts.entity), [model]);
  const types = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();
    for (const { entity, typeLabel } of all) counts.set(entity!.type, { label: typeLabel, count: (counts.get(entity!.type)?.count ?? 0) + 1 });
    return [...counts];
  }, [all]);

  const rows = useMemo(() => {
    const wanted = query.trim().toLowerCase();
    const direction = sort.up ? 1 : -1;
    const first = SORT_VALUES[sort.key];
    return all
      .filter((facts) => inScope(facts, scope) && (!type || facts.entity!.type === type) && facts.name.toLowerCase().includes(wanted))
      .sort((a, b) => direction * (first(a) - first(b))
        || SORT_VALUES.risk(b) - SORT_VALUES.risk(a)
        || SORT_VALUES.confidence(b) - SORT_VALUES.confidence(a)
        || SORT_VALUES.relations(b) - SORT_VALUES.relations(a));
  }, [all, query, scope, sort, type]);

  const canFold = rows.length > LIMIT + 1;
  const shown = canFold && !expanded ? rows.slice(0, LIMIT) : rows;
  const scopes: Array<[Scope, string]> = [
    ['all', '全部'],
    ...LEVELS.filter((level) => level === 'high' || all.some((facts) => facts.risk === level)).map((level): [Scope, string] => [level, RISK_LEVEL_META[level].label]),
    ['alone', '没有关系'],
  ];

  const sortHeader = (key: SortKey, className?: string) => (
    <th className={className} scope="col" aria-sort={sort.key !== key ? 'none' : sort.up ? 'ascending' : 'descending'}>
      <button type="button" className="dash-sort" onClick={() => setSort({ key, up: sort.key === key && !sort.up })}>
        {SORT_LABELS[key]}
        <svg width="10" height="14" viewBox="0 0 10 14" aria-hidden="true"><path d="M1 5l4-4 4 4" /><path d="M1 9l4 4 4-4" /></svg>
      </button>
    </th>
  );

  function clear() {
    setQuery('');
    setType('');
    setScope('all');
  }

  return (
    <Section
      title="实体表"
      id="risk-entity-table"
      className="dash-entities"
      extra={all.length > 0 ? (
        <div className="wb-seg" role="group" aria-label="按风险和关系筛选">
          {scopes.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={scope === value} onClick={() => setScope(value)}>
              {`${label} ${all.filter((facts) => inScope(facts, value)).length}`}
            </button>
          ))}
        </div>
      ) : null}
    >
      {all.length > 0 ? (
        <div className="dash-filters">
          <Input allowClear aria-label="搜索实体表" placeholder="搜索实体名称" value={query} onChange={(event) => setQuery(event.target.value)} />
          <Select
            aria-label="按类型筛选"
            value={type}
            onChange={setType}
            options={[{ value: '', label: '全部类型' }, ...types.map(([value, { label, count }]) => ({ value, label: `${label} ${count}` }))]}
          />
        </div>
      ) : null}

      {rows.length > 0 ? (
        <table className="wb-table dash-table">
          <thead>
            <tr>
              <th scope="col">实体</th>
              <th scope="col">类型</th>
              {sortHeader('risk')}
              {sortHeader('relations')}
              <th scope="col">出自</th>
              {sortHeader('confidence', 'wb-table__num')}
            </tr>
          </thead>
          <tbody>
            {shown.map((facts) => {
              const numbers = sourceList(facts.numbers);
              return (
                <tr key={facts.id} className={facts.id === pickedId ? 'is-picked' : undefined}>
                  <td>
                    <button type="button" className="wb-table__pick" aria-pressed={facts.id === pickedId} onClick={() => onPick(facts.id)}>{facts.name}</button>
                    <small className="wb-only-phone">{`${facts.typeLabel}，${numbers}`}</small>
                  </td>
                  <td>{facts.typeLabel}</td>
                  <td><RiskLevelTag level={facts.risk} /></td>
                  <td><RelationCell facts={facts} /></td>
                  <td>{numbers}</td>
                  <td className="wb-table__num"><Confidence value={facts.entity!.confidence} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : all.length > 0 ? (
        <div className="dash-nothing">
          <p>没有符合条件的实体。</p>
          <button type="button" className="wb-btn wb-btn--small" onClick={clear}>清除筛选</button>
        </div>
      ) : <p className="wb-note">这批材料没有抽出实体。</p>}

      {canFold ? (
        <div className="dash-fold">
          <button type="button" className="wb-btn wb-btn--small" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? `只看前 ${LIMIT} 个` : `显示全部 ${rows.length} 个`}
          </button>
          <span className="wb-note">{`现在显示 ${shown.length} 个，按${SORT_LABELS[sort.key]}排序`}</span>
        </div>
      ) : null}
    </Section>
  );
}

export default EntityTable;
