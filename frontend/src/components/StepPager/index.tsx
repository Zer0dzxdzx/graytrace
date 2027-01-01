import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowIcon } from '../Marks';

interface StepPagerProps {
  prev?: { to: string; label: string };
  next?: { to: string; label: string };
  /** 放在「下一步」前面的次要操作 */
  children?: ReactNode;
  label?: string;
}

/** 页面末尾的翻页，每页只出现一次。 */
function StepPager({ prev, next, children, label = '上一步与下一步' }: StepPagerProps) {
  return (
    <nav className="wb-pager" aria-label={label}>
      {prev ? (
        <Link className="wb-btn" to={prev.to}>
          <ArrowIcon back />
          上一步：{prev.label}
        </Link>
      ) : null}
      <div className="wb-pager__next">
        {children}
        {next ? (
          <Link className="wb-btn wb-btn--fill" to={next.to}>
            下一步：{next.label}
            <ArrowIcon />
          </Link>
        ) : null}
      </div>
    </nav>
  );
}

export default StepPager;
