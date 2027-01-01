import { useState, type ReactNode } from 'react';

export interface ListItem {
  key: string;
  title: ReactNode;
  /** 最左边：等级标牌 <RiskLevelTag />，或一个圆圈 <i className="wb-ring wb-ring--red" /> */
  lead?: ReactNode;
  /** 跟在标题后面的小字 */
  note?: ReactNode;
  /** 最右边的数字 */
  value?: ReactNode;
}

interface ListProps {
  items: ListItem[];
  /** 读屏用的列表名，要说清楚是什么：6 条风险结论 */
  label: string;
  pickedKey?: string | null;
  onPick: (key: string) => void;
  /** 先显示几条，其余点按钮展开。只多出一条时直接全部显示 */
  limit?: number;
  /** 展开按钮上的量词：显示全部 22 个 */
  unit?: string;
  /** 一条都没有时显示的话 */
  empty?: ReactNode;
}

/** 可以点选的一列，整行都是按钮。选中的那行变成黑底，原文由 SourceStrip 显示。 */
function List({ items, label, pickedKey, onPick, limit = Infinity, unit = '条', empty = '没有内容' }: ListProps) {
  const [expanded, setExpanded] = useState(false);

  if (items.length === 0) return <p className="wb-note">{empty}</p>;

  const canFold = items.length > limit + 1;
  // 选中的那条被折叠时直接展开，不然用户找不到它
  const pickedIsHidden = canFold && items.findIndex((item) => item.key === pickedKey) >= limit;
  const showAll = !canFold || expanded || pickedIsHidden;

  return (
    <>
      <ol className="wb-list" aria-label={label}>
        {(showAll ? items : items.slice(0, limit)).map((item) => (
          <li key={item.key}>
            <button type="button" aria-pressed={item.key === pickedKey} onClick={() => onPick(item.key)}>
              {item.lead ? <span className="wb-list__lead">{item.lead}</span> : null}
              <span className="wb-list__text">
                <strong>{item.title}</strong>
                {item.note ? <> <small>{item.note}</small></> : null}
              </span>
              {item.value !== undefined ? <span className="wb-list__value">{item.value}</span> : null}
            </button>
          </li>
        ))}
      </ol>
      {canFold && !pickedIsHidden ? (
        <button type="button" className="wb-btn wb-btn--small" aria-expanded={showAll} onClick={() => setExpanded(!expanded)}>
          {showAll ? `只看前 ${limit} ${unit}` : `显示全部 ${items.length} ${unit}`}
        </button>
      ) : null}
    </>
  );
}

export default List;
