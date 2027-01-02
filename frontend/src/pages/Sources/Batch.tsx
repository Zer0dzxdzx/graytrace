import type { CollectorItem, CollectorRun } from '../../api/collectors';
import ItemRow from './ItemRow';
import { groupItems, isDemo, troublesOf } from './sources';

interface BatchProps {
  run: CollectorRun;
  /** 还在读，或者没读出来，是 null */
  items: CollectorItem[] | null;
  isReadOnly: boolean;
}

function headingOf({ date, itemCount }: CollectorRun, isReadOnly: boolean): string {
  if (isDemo(date)) return `${date} 演示批次，${itemCount} 条模拟内容`;
  return `${date} ${isReadOnly ? '公开来源' : '采集'}，${itemCount} 条`;
}

/** 左边下半：选中的这一批采到了什么，哪里没采全。 */
function Batch({ run, items, isReadOnly }: BatchProps) {
  const { date, fallbackCount } = run;
  const notes = isDemo(date)
    ? ['这批是编的样例，用来演示流程，不是真的采集结果。']
    : troublesOf(run);
  if (fallbackCount > 0) notes.unshift(`其中 ${fallbackCount} 条是备用样本。`);
  // 要分析的那批照原来的顺序一条一条列，不然和案件里的编号对不上
  const groups =
    items &&
    (isReadOnly
      ? groupItems(items, run)
      : items.map((item) => ({ items: [item], isBackup: false })));

  return (
    <section className="src-batch" aria-label={`${date} 这一批`}>
      <h2 className="ui-sub">{headingOf(run, isReadOnly)}</h2>
      {notes.length > 0 ? (
        <p className="ui-lead">
          {notes.map((note) => (
            <span key={note}>{note}</span>
          ))}
        </p>
      ) : null}
      {groups ? (
        <ul>
          {groups.map((group, i) => (
            <ItemRow key={group.items[0].id} n={i + 1} date={date} group={group} />
          ))}
        </ul>
      ) : null}
      {groups?.length === 0 ? <p className="ui-none">这批没有采到内容。</p> : null}
    </section>
  );
}

export default Batch;
