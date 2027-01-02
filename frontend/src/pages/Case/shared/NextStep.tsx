import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { firstToDo } from '../../../case/buildCase';
import { useCase } from '../../../case/useCase';
import { routes } from '../../../routes';
import NextCaseLink from './NextCaseLink';

/** 结案以后：改主意了可以重新打开，不然去下一个案件。 */
export function ClosedSteps() {
  const { caseId, reopen } = useCase();
  return (
    <>
      <button type="button" className="ui-btn" onClick={reopen}>
        重新打开
      </button>
      <NextCaseLink caseId={caseId} />
    </>
  );
}

/** 回去判第一条还没判的 */
export function BackToWork() {
  const { caseId, view } = useCase();
  return (
    <Link className="ui-btn ui-btn--fill" to={routes.work(caseId, { m: firstToDo(view)?.n })}>
      回去研判，还有 {view.counts.open} 条
    </Link>
  );
}

interface NextStepProps {
  /** 没判完时，除了回去判还能做的 */
  meanwhile?: ReactNode;
  /** 都判完了，这一页的下一步 */
  children: ReactNode;
}

/** 处置和报告最下面的下一步。没判完就先回去判。 */
function NextStep({ meanwhile, children }: NextStepProps) {
  const { view, isClosed } = useCase();
  if (isClosed) return <ClosedSteps />;
  if (view.counts.open === 0) return children;
  return (
    <>
      {meanwhile}
      <BackToWork />
    </>
  );
}

export default NextStep;
