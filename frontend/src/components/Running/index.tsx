import './style.css';
import type { CSSProperties } from 'react';
import type { BatchItem } from '../../case/useCreateCase';
import PageTitle from '../PageTitle';
import Waited from './Waited';

const STOPS = ['打码', '认线索', '连关系', '写报告'];
const at = (i: number) => `${(i * 100) / (STOPS.length - 1)}%`;

interface RunningProps {
  items: readonly BatchItem[];
  /** 什么时候开始的 */
  since: number;
}

/** 正在分析，占左边一栏。结果一次全回来，中途不知道到了哪一步，所以四站一直空着，只有线在动。 */
function Running({ items, since }: RunningProps) {
  return (
    <section className="ui-stage run">
      <div className="ui-headrow" role="status">
        <PageTitle title={`正在分析 ${items.length} 条材料`} />
        <Waited since={since} />
      </div>
      <div
        className="run-line"
        role="img"
        aria-label={`会依次${STOPS.join('、')}，全部做完一起出结果`}
      >
        <svg aria-hidden="true">
          <line x1="0" y1="20" x2="100%" y2="20" />
          <line className="run-line__move" x1="0" y1="20" x2="100%" y2="20" />
          {STOPS.map((stop, i) => (
            <circle key={stop} cx={at(i)} cy="20" r="13" />
          ))}
        </svg>
        {STOPS.map((stop, i) => (
          <span key={stop} style={{ '--at': at(i) } as CSSProperties}>
            {stop}
          </span>
        ))}
      </div>
      <ol className="run-items">
        {items.map(({ content }, i) => (
          <li key={i}>
            <small>{i + 1}</small>
            <p>{content || '（空的）'}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

export default Running;
