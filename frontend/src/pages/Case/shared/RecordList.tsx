import { shortTime } from '../../../case/time';
import { OLDER_NOTE, type CaseRecords } from './records';

interface RecordListProps {
  records: CaseRecords;
  /** 右栏里最近的在最上面；报告里从早到晚 */
  isNewestFirst?: boolean;
}

/** 处理记录：谁也改不了的那份，时间是服务器记的。 */
function RecordList({ records: { lines, older }, isNewestFirst = false }: RecordListProps) {
  if (lines.length + older.length === 0) return <p className="ui-hint">还没有记录。</p>;
  const old =
    older.length > 0 ? (
      <div className="ui-log--old">
        <p className="ui-hint">{OLDER_NOTE}</p>
        <ul className="ui-log">
          {older.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
    ) : null;
  return (
    <>
      {isNewestFirst ? null : old}
      <ol className="ui-log">
        {(isNewestFirst ? [...lines].reverse() : lines).map(({ key, text, at, more }) => (
          <li key={key}>
            <span>{text}</span>
            <small>{[shortTime(at), ...more].join('，')}</small>
          </li>
        ))}
      </ol>
      {isNewestFirst ? old : null}
    </>
  );
}

export default RecordList;
