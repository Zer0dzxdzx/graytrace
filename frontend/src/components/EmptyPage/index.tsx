import type { ReactNode } from 'react';
import PageTitle from '../PageTitle';

interface EmptyPageProps {
  title: string;
  /** 为什么是空的 */
  children?: ReactNode;
  /** 下一步点哪里，第一个用实心按钮 */
  actions?: ReactNode;
}

/** 整页都没有内容：案件打不开、还没有案件。 */
function EmptyPage({ title, children, actions }: EmptyPageProps) {
  return (
    <div className="ui-page ui-empty">
      <PageTitle title={title} />
      {children ? <p className="ui-lead">{children}</p> : null}
      {actions ? <div className="ui-empty__act">{actions}</div> : null}
    </div>
  );
}

export default EmptyPage;
