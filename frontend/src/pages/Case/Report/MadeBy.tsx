import { tidy } from '../../../utils/tidy';
import type { CaseReport } from './caseReport';

/** 页面上的编号只写这么多位，够认出是哪一份 */
const SHORT_ID = 8;

/** 报告最后的小字：谁写的、用了多久、编号和时间。编号和时间都不拆到两行。 */
function MadeBy({
  report: { tally, madeBy, stamp },
  hasFullId = false,
}: {
  report: CaseReport;
  /** 导出的文件里编号写全 */
  hasFullId?: boolean;
}) {
  const hasFalseAlarm = tally.some(({ name, n }) => name === '误报' && n > 0);
  return (
    <p className="rp-made">
      {hasFalseAlarm ? '标为误报的不写进报告。' : ''}
      {tidy(madeBy.join(''))}
      {stamp ? (
        <>
          报告编号 <span>{hasFullId ? stamp.id : stamp.id.slice(0, SHORT_ID)}</span>
          {stamp.at ? (
            <>
              ，生成于 <span>{stamp.at}</span>
            </>
          ) : null}
          。
        </>
      ) : null}
    </p>
  );
}

export default MadeBy;
