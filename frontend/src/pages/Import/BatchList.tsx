import { useState } from 'react';
import type { RawIntelImportRequest } from '../../../../contracts/generated/types';
import { formatTime } from '../../utils/time';
import { findProblem, sourceLabel } from './batch';

const LIMIT = 8;

interface BatchListProps {
  items: RawIntelImportRequest[];
  /** 原文就在上面的输入框里，这里每条最多显示 4 行 */
  clamp?: boolean;
  /** 分析过的一批：每条后来是材料几，null = 清洗时去掉了。没分析过就只写第几条，因为去重以后编号会变 */
  numbers?: Array<number | null>;
}

/** 这一批情报，一条一行，左边一条线按顺序串起来。不能分析的写明原因。 */
export default function BatchList({ items, clamp = false, numbers }: BatchListProps) {
  const [expanded, setExpanded] = useState(false);
  // 有问题的条目不能藏在折叠里
  const canFold = items.length > LIMIT + 1 && !items.slice(LIMIT).some(findProblem);
  const shown = canFold && !expanded ? items.slice(0, LIMIT) : items;

  return (
    <div className="import-batch">
      <div className="import-batch__head" aria-hidden="true">
        <span>原始文本</span>
        <span>来源和时间</span>
      </div>
      <ol className={shown.length < items.length ? 'import-batch__more' : undefined}>
        {shown.map((item, i) => {
          const problem = findProblem(item);
          return (
            <li key={i}>
              <b>{!numbers ? `第 ${i + 1} 条` : numbers[i] === null ? '已去除' : `材料 ${numbers[i]}`}</b>
              <div>
                {item.content ? <p className={clamp ? 'import-batch__clamp' : undefined}>{item.content}</p> : null}
                {problem ? <p className="import-batch__problem">不能分析：{problem}</p> : null}
              </div>
              {problem ? null : <span className="wb-meta">{sourceLabel(item.sourceType)}，{formatTime(item.createdAt)}</span>}
            </li>
          );
        })}
      </ol>
      {canFold ? (
        <button type="button" className="wb-btn wb-btn--small" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? `只看前 ${LIMIT} 条` : `显示全部 ${items.length} 条`}
        </button>
      ) : null}
    </div>
  );
}
