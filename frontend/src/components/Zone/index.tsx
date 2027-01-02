import { useId, type ReactNode } from 'react';

interface ZoneProps {
  title: string;
  /** 标题下面，不跟着列表滚：筛选、说明 */
  top?: ReactNode;
  /** 会滚的那一段 */
  children?: ReactNode;
  /** 刚做完一步的提示条 */
  toast?: ReactNode;
  /** 贴在底部：进度、下一步 */
  foot?: ReactNode;
}

/** 右边灰蓝那一栏，放这一页要做的事。手机上排在正文下面。 */
function Zone({ title, top, children, toast, foot }: ZoneProps) {
  const headingId = useId();
  return (
    <aside className="ui-zone" aria-labelledby={headingId}>
      <h2 id={headingId}>{title}</h2>
      {top}
      {children ? <div className="ui-rows">{children}</div> : null}
      {toast}
      {foot ? <div className="ui-foot">{foot}</div> : null}
    </aside>
  );
}

export default Zone;
