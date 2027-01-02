import type { ReactNode } from 'react';

interface ErrorStripProps {
  /** 哪件事没成：「材料 3 没存上。」 */
  title: string;
  /** 为什么，还能怎么办 */
  children?: ReactNode;
  onRetry?: () => void;
  isRetrying?: boolean;
  /** 按钮上的字。再试也没用、要先做别的时才改 */
  action?: string;
}

/** 出错时的红条。能再试的事都给「重试」。 */
function ErrorStrip({
  title,
  children,
  onRetry,
  isRetrying = false,
  action = '重试',
}: ErrorStripProps) {
  return (
    <div className="ui-fail" role="alert">
      <p>
        <b>{title}</b>
        {children}
      </p>
      {onRetry ? (
        <button type="button" className="ui-btn" disabled={isRetrying} onClick={onRetry}>
          {isRetrying ? '正在重试…' : action}
        </button>
      ) : null}
    </div>
  );
}

export default ErrorStrip;
