import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { CaseListItem } from '../../api/cases';
import { shortTime } from '../../case/time';
import { FAILED, missedWords, VERDICT_WORDS } from '../../case/words';
import Icon from '../../components/Icon';
import RiskTag from '../../components/RiskTag';
import { routes } from '../../routes';
import { tidy } from '../../utils/tidy';
import DeleteAsk from './DeleteAsk';
import RenameForm from './RenameForm';
import Track from './Track';

/** 没有等级可写时写什么 */
function noLevel({ missedCount, suspiciousCount, failedCount }: CaseListItem): string {
  if (missedCount > 0) return VERDICT_WORDS.missed.short;
  if (suspiciousCount > 0) return '都是误报';
  return failedCount > 0 ? '还不清楚' : '没发现风险';
}

function State({ item }: { item: CaseListItem }) {
  const { status, suspiciousCount, openCount } = item;
  // 结案的时间就是右边的「最近改动」，结了案就不能再改
  if (status === 'closed')
    return (
      <span className="ui-closed">
        <Icon name="tick" />
        已结案
      </span>
    );
  return (
    <>
      {suspiciousCount > 0 ? <Track {...item} /> : null}
      <small>
        {openCount > 0 ? `已处理 ${suspiciousCount - openCount} / ${suspiciousCount}` : '待结案'}
      </small>
    </>
  );
}

interface CaseRowProps {
  item: CaseListItem;
  /** 上面蓝块里写着的是第几条材料。蓝块写的不是这个案件就没有 */
  shownAbove?: number;
  onRename: (title: string) => Promise<void>;
  onDelete: () => Promise<void>;
}

type Editing = 'rename' | 'delete';

/** 一个案件。整行都能点进去；改名和删除就在这一行里做。 */
function CaseRow({ item, shownAbove, onRename, onDelete }: CaseRowProps) {
  const [editing, setEditing] = useState<Editing | null>(null);
  // 做完或取消以后，焦点回到刚才点的那个按钮
  const [last, setLast] = useState<Editing | null>(null);
  const { title, topRisk, messageCount, suspiciousCount, updatedAt, status } = item;
  const { missedCount, failedCount } = item;
  const counts = [
    `${messageCount} 条`,
    ...(suspiciousCount > 0 ? [`${suspiciousCount} 条可疑`] : []),
    ...(missedCount > 0 ? [missedWords(missedCount)] : []),
    ...(failedCount > 0 ? [`${failedCount} 条${FAILED}`] : []),
  ];

  function close() {
    setLast(editing);
    setEditing(null);
  }

  return (
    <tr className={editing ? undefined : 'cases-go'}>
      <td>
        {editing === 'rename' ? (
          <RenameForm title={title} onSave={onRename} onClose={close} />
        ) : (
          <>
            <Link className="cases-name" to={routes.work(item.id)}>
              {title}
            </Link>
            {topRisk ? (
              <p className="cases-said">
                {topRisk.messageNumber === shownAbove ? '就是上面这句' : tidy(topRisk.quoteMasked)}
              </p>
            ) : null}
          </>
        )}
      </td>
      {editing === 'delete' ? (
        <td colSpan={4}>
          <DeleteAsk title={title} onDelete={onDelete} onClose={close} />
        </td>
      ) : (
        <>
          <td>
            {topRisk ? (
              <RiskTag level={topRisk.level} />
            ) : (
              <span className="cases-plain">{noLevel(item)}</span>
            )}
          </td>
          <td className={`cases-count${failedCount > 0 ? ' has-failed' : ''}`}>
            {counts.map((text, i) => (
              <span key={text}>
                {text}
                {i < counts.length - 1 ? '，' : ''}
              </span>
            ))}
          </td>
          <td>
            <State item={item} />
          </td>
          <td>
            <time dateTime={updatedAt}>{shortTime(updatedAt)}</time>
            {editing ? null : (
              <div className="cases-tools">
                {status === 'closed' ? null : (
                  <button
                    type="button"
                    autoFocus={last === 'rename'}
                    aria-label={`给「${title}」改名`}
                    onClick={() => setEditing('rename')}
                  >
                    改名
                  </button>
                )}
                <button
                  type="button"
                  autoFocus={last === 'delete'}
                  aria-label={`删除「${title}」`}
                  onClick={() => setEditing('delete')}
                >
                  删除
                </button>
              </div>
            )}
          </td>
        </>
      )}
    </tr>
  );
}

export default CaseRow;
