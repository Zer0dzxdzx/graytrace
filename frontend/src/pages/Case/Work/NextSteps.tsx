import { Link } from 'react-router-dom';
import type { CaseCounts } from '../../../case/types';
import { useCase } from '../../../case/useCase';
import { leftWords } from '../../../case/words';
import Icon from '../../../components/Icon';
import Progress from '../../../components/Progress';
import { routes } from '../../../routes';
import { ClosedSteps } from '../shared/NextStep';

interface StepsProps {
  /** 去看另一条没分析成的或没看过的。只剩眼前这一条时没有 */
  onSeeUnread?: () => void;
}

/** 风险都判完了，接下来去哪。 */
export function NextSteps({ onSeeUnread }: StepsProps) {
  const {
    caseId,
    view: { counts },
    isClosed,
  } = useCase();
  if (isClosed) return <ClosedSteps />;
  const left = leftWords(counts);
  if (!left)
    return (
      <Link className="ui-btn ui-btn--fill" to={routes.actions(caseId)}>
        去处置
        <Icon name="right" />
      </Link>
    );
  return (
    <>
      <p className="work-unread">
        <b>还有 {left}</b>
        {counts.failed > 0 ? '没有结果，不等于安全。' : '系统没发现风险，不等于安全。'}
      </p>
      {onSeeUnread ? (
        <button type="button" className="ui-btn ui-btn--fill" onClick={onSeeUnread}>
          去看看
        </button>
      ) : null}
      <Link className="ui-btn" to={routes.actions(caseId)}>
        去处置
      </Link>
    </>
  );
}

/** 「还有 N 条没看过」已经说清了，就不再画进度 */
const showsProgress = (counts: CaseCounts, isClosed: boolean) =>
  counts.risky > 0 && (counts.open > 0 || !leftWords(counts) || isClosed);

/** 右栏底部：判了几条，下一步去哪。 */
export function QueueFoot({ onSeeUnread }: StepsProps) {
  const {
    view: { counts },
    isClosed,
  } = useCase();
  return (
    <>
      {showsProgress(counts, isClosed) ? (
        <Progress done={counts.done} total={counts.risky} />
      ) : null}
      {counts.open > 0 && !isClosed ? (
        <button type="button" className="ui-btn ui-btn--fill" disabled>
          还有 {counts.open} 条待确认
        </button>
      ) : (
        <NextSteps onSeeUnread={onSeeUnread} />
      )}
    </>
  );
}
