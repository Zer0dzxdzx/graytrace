import type { ReactNode } from 'react';

interface SectionProps {
  title: string;
  note?: ReactNode;
  /** 标题右边：一句小字，或筛选、操作按钮 */
  extra?: ReactNode;
  /** small = 次要分区，标题小一号 */
  size?: 'small';
  id?: string;
  label?: string;
  className?: string;
  children?: ReactNode;
}

/** 页面里的一个分区：标题、一句说明、右侧操作、内容。分区之间只靠留白隔开，不画线不加框。 */
function Section({ title, note, extra, size, id, label, className, children }: SectionProps) {
  return (
    <section
      id={id}
      className={['wb-section', size === 'small' && 'wb-section--small', className].filter(Boolean).join(' ')}
      aria-label={label ?? title}
    >
      <div className="wb-section__head">
        <h2>{title}</h2>
        {extra ? <div className="wb-section__extra">{extra}</div> : null}
        {note ? <p className="wb-note">{note}</p> : null}
      </div>
      {children}
    </section>
  );
}

export default Section;
