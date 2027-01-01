import type { ReactNode } from 'react';

interface EmptyStateProps {
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}

/** 空状态：说清楚这里会出现什么、下一步点哪里。 */
function EmptyState({ title, children, actions }: EmptyStateProps) {
  return (
    <div className="wb-empty">
      <strong>{title}</strong>
      {children ? <p>{children}</p> : null}
      {actions ? <div className="wb-actions">{actions}</div> : null}
    </div>
  );
}

export default EmptyState;
