import { useRef, type ReactNode } from 'react';
import { shortTime } from '../../case/time';
import Icon from '../Icon';
import { useArrivalFocus } from './useArrivalFocus';

interface Fact {
  n: number;
  unit: string;
  /** 红字只给高危 */
  isRed?: boolean;
}

interface PageTitleProps {
  title: ReactNode;
  /** 结案的时间。有就写「已结案」；正在存、还没有时间的传 null */
  closedAt?: string | null;
  /** 标题旁的几个数，是 0 的不写 */
  facts?: Fact[];
}

/** 每页第一行：标题，后面跟几个数。 */
function PageTitle({ title, closedAt, facts = [] }: PageTitleProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const shown = facts.filter(({ n }) => n > 0);
  return (
    <div className="ui-title">
      <h1 ref={heading} tabIndex={-1}>
        {title}
      </h1>
      {closedAt === undefined ? null : (
        <span className="ui-closed">
          <Icon name="tick" />
          已结案
          {closedAt ? <small>{shortTime(closedAt)}</small> : null}
        </span>
      )}
      {shown.length > 0 ? (
        <span className="ui-facts">
          {shown.map(({ n, unit, isRed }) => (
            <span key={unit} className={isRed ? 'is-red' : undefined}>
              <b>{n}</b>
              {unit}
            </span>
          ))}
        </span>
      ) : null}
    </div>
  );
}

export default PageTitle;
