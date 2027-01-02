import type { CSSProperties } from 'react';
import type { CaseListItem } from '../../api/cases';

/** 一行放得下几个站，再多就画成一根条 */
const MAX_STOPS = 8;

/** 一小段线路：一个站是一条风险，高危的在前；判完的变蓝，还没判的高危是红圈。旁边有「已处理」的文字，所以读屏不念。 */
function Track({ suspiciousCount, highCount, openCount, openHighCount }: CaseListItem) {
  const done = suspiciousCount - openCount;
  if (suspiciousCount > MAX_STOPS) {
    return (
      <span
        className="cases-track cases-track--bar"
        style={{ '--part': done / suspiciousCount } as CSSProperties}
        aria-hidden="true"
      />
    );
  }
  const doneHigh = highCount - openHighCount;
  const stops = [
    ...Array<string>(doneHigh).fill('is-done'),
    ...Array<string>(openHighCount).fill('is-high'),
    ...Array<string>(done - doneHigh).fill('is-done'),
    ...Array<string>(openCount - openHighCount).fill(''),
  ];
  return (
    <span className="cases-track" aria-hidden="true">
      {stops.map((name, i) => (
        <i key={i} className={name} />
      ))}
    </span>
  );
}

export default Track;
