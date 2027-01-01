import { useMemo, useState } from 'react';
import { Input } from 'antd';
import type { Relation } from '../../../../contracts/generated/types';
import { Confidence, RelationTag } from '../../components/Marks';
import { sourceList, type MapModel } from '../../components/RelationGraph/model';
import { pickedId, relationSentence, type PickKind, type PickView } from '../../components/RelationGraph/usePick';
import Section from '../../components/Section';
import { relationMeta } from '../../constants/colors';

const LIMIT = 10;

interface RelationExplorerProps {
  model: MapModel;
  view: PickView | null;
  onPick: (kind: PickKind, id: string) => void;
}

/** 每条关系一行：谁连到谁，依据是哪条材料。点一行看原文。 */
function RelationExplorer({ model, view, onPick }: RelationExplorerProps) {
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  /** 只看和这个实体有关的 */
  const [entityId, setEntityId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  const { relations } = model.data;
  const counts = new Map<string, number>();
  for (const relation of relations) counts.set(relation.relationType, (counts.get(relation.relationType) ?? 0) + 1);

  const only = entityId ? model.entities.get(entityId) : undefined;
  const picked = view?.kind === 'entity' && view.id !== only?.id ? model.entities.get(view.id) : undefined;

  const rows = useMemo(() => {
    const wanted = query.trim().toLowerCase();
    const nameOf = (id: string) => model.entities.get(id)!.name.toLowerCase();
    return relations
      .filter((relation) => {
        const ends = [relation.sourceEntityId, relation.targetEntityId];
        return (!type || relation.relationType === type) && (!only || ends.includes(only.id)) && ends.some((id) => nameOf(id).includes(wanted));
      })
      .sort((a, b) => (model.homeOf.get(a.id) || Infinity) - (model.homeOf.get(b.id) || Infinity));
  }, [model, only, query, relations, type]);

  const canFold = rows.length > LIMIT + 1;

  function clear() {
    setQuery('');
    setType('');
    setEntityId(null);
  }

  const endpoint = (id: string) => {
    const facts = model.entities.get(id)!;
    // 全打码的名字里已经写了类型，下面就不再写一遍
    return { name: facts.name, note: facts.name.startsWith(facts.typeLabel) ? '' : facts.typeLabel };
  };

  const row = (relation: Relation) => {
    const [from, to] = [endpoint(relation.sourceEntityId), endpoint(relation.targetEntityId)];
    const numbers = sourceList(model.relationNumbers.get(relation.id)!);
    const isPicked = pickedId(view, 'relation') === relation.id;
    return (
      <tr key={relation.id} className={isPicked ? 'is-picked' : undefined}>
        <td>
          <button
            type="button"
            className="wb-table__pick"
            aria-pressed={isPicked}
            aria-label={relationSentence(model, relation)}
            onClick={() => onPick('relation', relation.id)}
          >
            {from.name}
          </button>
          <small>{from.note}</small>
        </td>
        <td>
          <RelationTag type={relation.relationType} />
          <small className="wb-only-phone">{numbers}</small>
        </td>
        <td>
          <strong>{to.name}</strong>
          <small>{to.note}</small>
        </td>
        <td>{numbers}</td>
        <td className="wb-table__num"><Confidence value={relation.confidence} /></td>
      </tr>
    );
  };

  return (
    <Section
      title="绑定的关系"
      className="link-relations"
      extra={counts.size > 1 ? (
        <div className="wb-seg" role="group" aria-label="按关系类型筛选">
          <button type="button" aria-pressed={type === ''} onClick={() => setType('')}>{`全部 ${relations.length}`}</button>
          {[...counts].map(([value, count]) => (
            <button key={value} type="button" aria-pressed={type === value} onClick={() => setType(value)}>{`${relationMeta(value).label} ${count}`}</button>
          ))}
        </div>
      ) : null}
    >
      {relations.length === 0 ? <p className="wb-note">暂无关系数据。同一条材料里没有能连起来的实体。</p> : (
        <>
          <div className="link-filters">
            <Input allowClear aria-label="搜索关系" placeholder="搜索实体…" value={query} onChange={(event) => setQuery(event.target.value)} />
            <p className="wb-note">
              {only ? `只看「${only.name}」的 ${only.relations.length} 条关系` : `${counts.size} 种关系，${relations.length} 条连接`}
            </p>
            {only ? <button type="button" className="wb-link" onClick={() => setEntityId(null)}>看全部关系</button> : null}
            {picked && picked.relations.length > 0 ? (
              <button type="button" className="wb-link" onClick={() => setEntityId(picked.id)}>{`只看「${picked.name}」的 ${picked.relations.length} 条关系`}</button>
            ) : null}
          </div>

          {rows.length > 0 ? (
            <table className="wb-table link-table">
              <thead>
                <tr>
                  <th scope="col">起点</th>
                  <th scope="col">关系</th>
                  <th scope="col">终点</th>
                  <th scope="col">出自</th>
                  <th scope="col" className="wb-table__num">置信度</th>
                </tr>
              </thead>
              <tbody>{(canFold && !expanded ? rows.slice(0, LIMIT) : rows).map(row)}</tbody>
            </table>
          ) : (
            <div className="link-nothing">
              <p>无匹配关系</p>
              <button type="button" className="wb-btn wb-btn--small" onClick={clear}>清除筛选</button>
            </div>
          )}

          {canFold ? (
            <button type="button" className="wb-btn wb-btn--small link-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {expanded ? `只看前 ${LIMIT} 条` : `显示全部 ${rows.length} 条`}
            </button>
          ) : null}
        </>
      )}
    </Section>
  );
}

export default RelationExplorer;
