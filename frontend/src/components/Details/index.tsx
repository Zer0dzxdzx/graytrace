import type { ReactNode } from 'react';
import Icon from '../Icon';

/** 点开才看的一块：「看证据」「重复 2 条，已合并」。 */
function Details({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="ui-details">
      <summary>
        <Icon name="right" />
        {label}
      </summary>
      {children}
    </details>
  );
}

export default Details;
