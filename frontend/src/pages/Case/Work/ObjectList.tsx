import { useMemo, useState } from 'react';
import type { CaseView } from '../../../case/types';
import RiskTag from '../../../components/RiskTag';
import { entityTypeLabel } from '../../../constants/entities';
import FilterTabs from './FilterTabs';
import NumberLinks from './NumberLinks';
import {
  daysOf,
  filterObjects,
  objectRows,
  objectTabs,
  type ObjectKind,
  type ObjectRow,
} from './objects';

interface DaysProps {
  first: string;
  last: string;
  from: string;
  to: string;
  onChange: (days: { from: string; to: string }) => void;
}

/** 按消息是哪天发的筛。两头都可以空着。 */
function Days({ first, last, from, to, onChange }: DaysProps) {
  const range = { min: first, max: last };
  return (
    <div className="work-days" role="group" aria-label="按时间筛">
      <label>
        从
        <input
          type="date"
          aria-label="从哪天"
          value={from}
          {...range}
          onChange={({ target }) => onChange({ from: target.value, to })}
        />
      </label>
      <label>
        到
        <input
          type="date"
          aria-label="到哪天"
          value={to}
          {...range}
          onChange={({ target }) => onChange({ from, to: target.value })}
        />
      </label>
      {from || to ? (
        <button type="button" className="ui-link" onClick={() => onChange({ from: '', to: '' })}>
          不限时间
        </button>
      ) : null}
    </div>
  );
}

function Row({
  row,
  selected,
  onPick,
}: {
  row: ObjectRow;
  selected: number;
  onPick: (n: number) => void;
}) {
  const { name, aside, type, isHigh, isRemoved, linked, messages } = row;
  return (
    <tr>
      <td>
        <div className="work-who">
          <b>
            {name}
            {aside ? <small>{aside}</small> : null}
            {isRemoved ? <small>处置里去掉了</small> : null}
          </b>
          {isHigh ? <RiskTag level="high" /> : null}
        </div>
      </td>
      <td>{entityTypeLabel(type)}</td>
      <td className={linked.length > 0 ? 'work-linked' : undefined}>
        {linked.length > 0 ? linked.join('、') : <small>没有连线</small>}
      </td>
      <td>
        材料 <NumberLinks numbers={messages} selected={selected} onPick={onPick} />
      </td>
    </tr>
  );
}

interface ObjectListProps {
  view: CaseView;
  query: string;
  selected: number;
  onPick: (n: number) => void;
}

/** 对象列表：认出来的每个账号、群、链接，连着谁，出现在哪几条材料里。 */
function ObjectList({ view, query, selected, onPick }: ObjectListProps) {
  const [kind, setKind] = useState<ObjectKind>('all');
  const [days, setDays] = useState({ from: '', to: '' });
  const all = useMemo(() => objectRows(view), [view]);
  const range = useMemo(() => daysOf(view), [view]);
  const shown = filterObjects(all, { query, kind, ...days }, view);
  const isFiltered = query.trim() !== '' || kind !== 'all' || days.from !== '' || days.to !== '';
  const loose = shown.filter(({ linked }) => linked.length === 0).length;
  const count = `${isFiltered ? '找到' : '共'} ${shown.length} 个${loose > 0 && kind !== 'loose' ? `，其中 ${loose} 个没有连线` : ''}`;

  return (
    <>
      <div className="work-things">
        <div className="work-filters">
          <FilterTabs label="只看哪一类" tabs={objectTabs(all)} value={kind} onChange={setKind} />
          {range ? <Days {...range} {...days} onChange={setDays} /> : null}
        </div>
        <div className="work-table">
          {shown.length > 0 ? (
            <table className="ui-table">
              <thead>
                <tr>
                  <th scope="col">对象</th>
                  <th scope="col">类型</th>
                  <th scope="col">连到</th>
                  <th scope="col">出现在</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((row) => (
                  <Row key={row.key} row={row} selected={selected} onPick={onPick} />
                ))}
              </tbody>
            </table>
          ) : (
            <p className="ui-none">
              {all.length > 0 ? '没有找到，换个条件试试。' : '这批材料里没找到账号、群或链接。'}
            </p>
          )}
        </div>
      </div>
      <p className="work-count" role="status">
        {count}
      </p>
    </>
  );
}

export default ObjectList;
