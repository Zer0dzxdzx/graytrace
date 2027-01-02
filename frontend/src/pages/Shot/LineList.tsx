import { useEffect, useRef } from 'react';
import Icon from '../../components/Icon';
import { doubtOf, isBlank, isOpen, keptOf, textOf, type Line } from './lines';

function State({ line }: { line: Line }) {
  if (isOpen(line))
    return <span className="ui-row__state">{isBlank(line) ? '空的' : '待核对'}</span>;
  return line.isChecked && !doubtOf(line) ? (
    <span className="ui-row__state is-waiting">
      <Icon name="tick" />
      已核对
    </span>
  ) : null;
}

interface LineListProps {
  lines: readonly Line[];
  picked: Line | undefined;
  onPick: (id: number) => void;
  onPutBack: (line: Line) => void;
}

/** 右栏：留下的每一条，和去掉的那些。 */
function LineList({ lines, picked, onPick, onPutBack }: LineListProps) {
  const list = useRef<HTMLOListElement>(null);
  const dropped = lines.filter(({ isDropped }) => isDropped);

  // 选中的那行露出来。只滚右栏自己，手机上右栏不滚，就不动
  useEffect(() => {
    const row = list.current?.querySelector<HTMLElement>('[aria-current]');
    const room = list.current?.parentElement;
    if (!row || !room || room.scrollHeight <= room.clientHeight) return;
    const above = row.getBoundingClientRect().top - room.getBoundingClientRect().top;
    const below = above + row.offsetHeight - room.clientHeight;
    if (above < 0) room.scrollTop += above;
    else if (below > 0) room.scrollTop += below;
  }, [picked?.id]);

  return (
    <>
      <ol ref={list}>
        {keptOf(lines).map((line, i) => (
          <li key={line.id}>
            <button
              type="button"
              className="ui-row shot-row"
              aria-current={line === picked ? 'true' : undefined}
              onClick={() => onPick(line.id)}
            >
              <b>{i + 1}</b>
              <span>{textOf(line)}</span>
              <State line={line} />
            </button>
          </li>
        ))}
      </ol>
      {dropped.length > 0 ? (
        <>
          <h3>去掉的</h3>
          <ul>
            {dropped.map((line) => (
              <li key={line.id}>
                <button
                  type="button"
                  className="ui-row shot-row is-dropped"
                  onClick={() => onPutBack(line)}
                >
                  <span>{textOf(line)}</span>
                  <span className="ui-row__state">放回</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
}

export default LineList;
