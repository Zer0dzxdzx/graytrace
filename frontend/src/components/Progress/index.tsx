import type { CSSProperties } from 'react';

interface ProgressProps {
  done: number;
  total: number;
  label?: string;
}

/** 「已处理 2 / 5」，后面一条蓝线。 */
function Progress({ done, total, label = '已处理' }: ProgressProps) {
  const part = total > 0 ? done / total : 1;
  return (
    <div className="ui-progress">
      <span>
        {label} {done} / {total}
      </span>
      <i style={{ '--part': part } as CSSProperties} />
    </div>
  );
}

export default Progress;
