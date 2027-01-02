import { Link } from 'react-router-dom';
import type { CaseListItem } from '../../api/cases';
import type { CaseMessage } from '../../case/types';
import Icon from '../../components/Icon';
import MarkedText from '../../components/MarkedText';
import { RISK_LEVEL_META } from '../../constants/colors';
import { routes } from '../../routes';
import { findWords } from '../../utils/marks';
import type { FirstToDo } from './useFirstToDo';

/** 「材料 3，高危」 */
const whereIs = ({ n, top }: CaseMessage) =>
  [`材料 ${n}`, top && RISK_LEVEL_META[top.riskLevel].label].filter(Boolean).join('，');

interface NextCaseProps {
  item: CaseListItem;
  /** 还没读进来，或者没读出来，就是 null */
  first: FirstToDo | null;
}

/** 最该先看的那个案件，从这里接着做。 */
function NextCase({ item, first }: NextCaseProps) {
  return (
    <section className="ui-strip cases-next" aria-label="接着处理">
      <div className="ui-strip__from">
        <b>先看这条</b>
        <small>
          <span>{item.title}</span>
          {first ? <span>{whereIs(first.message)}</span> : null}
        </small>
      </div>
      <p className="ui-strip__say">
        {first ? (
          <MarkedText
            text={first.message.text}
            ranges={findWords(first.message.text, first.names)}
          />
        ) : (
          `还有 ${item.openCount} 条没处理`
        )}
      </p>
      <Link className="ui-btn ui-btn--fill" to={routes.work(item.id)}>
        继续处理
        <Icon name="right" />
      </Link>
    </section>
  );
}

export default NextCase;
