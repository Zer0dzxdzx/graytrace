import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { listCases, type CaseListItem } from '../../../api/cases';
import Icon from '../../../components/Icon';
import { routes } from '../../../routes';

/** 先去还有高危没判的，再去还有没判的，都没有就去没结案的。 */
function pickNext(items: CaseListItem[], caseId: string): CaseListItem | undefined {
  const others = items.filter(({ id, status }) => id !== caseId && status !== 'closed');
  return (
    others.find((item) => item.openHighCount > 0) ??
    others.find((item) => item.openCount > 0) ??
    others[0]
  );
}

/** 结案以后去哪。没有别的案件要处理，就回案件列表。 */
function NextCaseLink({ caseId }: { caseId: string }) {
  const [next, setNext] = useState<CaseListItem>();

  useEffect(() => {
    let isGone = false;
    listCases().then(
      ({ items }) => {
        if (!isGone) setNext(pickNext(items, caseId));
      },
      // 读不出来就回案件列表，那一页会说明原因
      () => undefined,
    );
    return () => {
      isGone = true;
    };
  }, [caseId]);

  return (
    <Link className="ui-btn ui-btn--fill" to={next ? routes.work(next.id) : routes.cases}>
      {next ? '下一个案件' : '回案件列表'}
      <Icon name="right" />
    </Link>
  );
}

export default NextCaseLink;
