import './style.css';
import { Link } from 'react-router-dom';
import type { CaseListItem } from '../../api/cases';
import Zone from '../../components/Zone';
import { routes } from '../../routes';
import { useCases } from '../../case/useCases';
import { FAILED, missedWords } from '../../case/words';

/** 右栏只放最近几个，全部的在案件列表 */
const SHOWN = 6;

/** 一小句不从中间断开 */
const NOTE = [
  '服务器只存打码后的内容，',
  '7 天没动过会自动删，也可以随时删。',
  '人名和写法特别的号码可能漏掉，',
  '别贴真实客户信息。',
];

function stateOf({ status, openCount }: CaseListItem): string {
  if (status === 'closed') return '已结案';
  return openCount > 0 ? `${openCount} 条待确认` : '待结案';
}

function Rows({ cases }: { cases: CaseListItem[] }) {
  return (
    <ol className="import-recent">
      {cases.slice(0, SHOWN).map((item) => (
        <li key={item.id}>
          <Link className="ui-row ui-row--plain" to={routes.work(item.id)}>
            <b>{item.title}</b>
            <span className={item.openCount > 0 ? 'ui-row__state' : 'ui-row__state is-waiting'}>
              {stateOf(item)}
            </span>
            <em>
              {item.messageCount} 条材料，{item.suspiciousCount} 条可疑
              {item.missedCount > 0 ? `，${missedWords(item.missedCount)}` : ''}
              {item.failedCount > 0 ? `，${item.failedCount} 条${FAILED}` : ''}
            </em>
          </Link>
        </li>
      ))}
    </ol>
  );
}

/** 导入页的右栏：最近的案件，底下说清楚会存什么。 */
function RecentCases() {
  const { cases, problem, isLoading, reload } = useCases();
  return (
    <Zone
      title="最近的案件"
      foot={
        <p className="ui-zone__note import-note">
          {NOTE.map((part) => (
            <span key={part}>{part}</span>
          ))}
        </p>
      }
    >
      {cases?.length ? <Rows cases={cases} /> : null}
      {cases?.length === 0 ? (
        <p className="ui-zone__note import-plain">还没有。分析完会自动存在这里。</p>
      ) : null}
      {!cases && !problem ? (
        <p className="ui-zone__note import-plain" role="status">
          正在加载…
        </p>
      ) : null}
      {!cases && problem ? (
        <div className="import-plain" role="alert">
          <p className="ui-zone__note">没有读出来。{problem}</p>
          <button
            type="button"
            className="ui-btn import-again"
            disabled={isLoading}
            onClick={reload}
          >
            {isLoading ? '正在重试…' : '重试'}
          </button>
        </div>
      ) : null}
      {cases && cases.length > SHOWN ? (
        <p className="import-plain">
          <Link className="ui-link" to={routes.cases}>
            看全部 {cases.length} 个案件
          </Link>
        </p>
      ) : null}
    </Zone>
  );
}

export default RecentCases;
