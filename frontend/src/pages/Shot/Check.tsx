import { useEffect, useRef, useState } from 'react';
import Icon from '../../components/Icon';
import KeyHint from '../../components/KeyHint';
import { useShortcuts } from '../../components/KeyHint/useShortcuts';
import Crop from './Crop';
import Editor from './Editor';
import { canSplit, doubtOf, isBlank, isOpen, keptOf, settle, type Line } from './lines';
import { useShot } from './shotStore';
import { drop, finish, join, pick, retype, split } from './steps';

interface Choice {
  label: string;
  run: () => void;
}

interface Question {
  ask?: string;
  choices: Choice[];
}

/** 现在要人定什么，最多两个选择，对应按键 1 和 2。没有要定的，就去下一处。 */
function questionOf(line: Line, n: number, nextOpen: Line | undefined): Question {
  const doubt = doubtOf(line);
  if (!isOpen(line))
    return { choices: nextOpen ? [{ label: '看下一处', run: () => pick(nextOpen.id) }] : [] };
  if (!doubt)
    return {
      choices: isBlank(line)
        ? []
        : [{ label: '核对好了', run: () => finish({ ...line, isChecked: true }, n) }],
    };

  const { text, other } = doubt;
  const answer = (label: string, word: string): Choice => ({
    label,
    run: () => finish(settle(line, word), n),
  });
  if (other === null) return { ask: `就是「${text}」吗？`, choices: [answer('就是', text)] };
  if (other === '')
    return { ask: `图上有「${text}」吗？`, choices: [answer('有', text), answer('没有', '')] };
  return {
    ask: '图上是哪个？',
    choices: [answer(`「${text}」`, text), answer(`「${other}」`, other)],
  };
}

function hintOf(line: Line): string | null {
  if (isBlank(line)) return '还空着，对着图补上；不要就点「不要这条」';
  if (!isOpen(line)) return null;
  if (line.isIncomplete) return '图上有字没认出来，请对着图补上';
  return doubtOf(line)?.other === null ? '可能认错。不对就直接改' : '可能认错，请对一下';
}

interface CheckProps {
  line: Line;
  /** 材料编号 */
  n: number;
}

/** 蓝块：图上的这一小块、认出来的字、要人定的事。 */
function Check({ line, n }: CheckProps) {
  const { lines, picture } = useShot();
  const strip = useRef<HTMLDivElement>(null);
  /** 光标停在第几个字前面 */
  const [caret, setCaret] = useState(0);
  const kept = keptOf(lines);
  const before = kept[n - 2];
  const { ask, choices } = questionOf(
    line,
    n,
    kept.find((each) => each !== line && isOpen(each)),
  );
  useShortcuts({ 1: choices[0]?.run, 2: choices[1]?.run });

  useEffect(() => {
    setCaret(0);
    strip.current?.scrollIntoView({ block: 'nearest' });
  }, [line.id]);

  /** 点完按钮就换掉了，焦点交给蓝块，接着按 Tab 还在这里 */
  const click = (run: () => void) => () => {
    run();
    strip.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <div
        ref={strip}
        className="ui-strip shot-check"
        role="group"
        aria-label={`材料 ${n}`}
        tabIndex={-1}
      >
        <div className="shot-check__from">
          <b>材料 {n}</b>
          <small role="status">{hintOf(line)}</small>
        </div>
        <div className="shot-pair">
          {picture && line.box ? (
            <Crop picture={picture} box={line.box} label={`图上的第 ${n} 条`} />
          ) : null}
          <Editor line={line} onEdit={retype} onCaret={setCaret} />
        </div>
        <div className="ui-strip__act">
          {ask ? <b>{ask}</b> : null}
          {choices.length > 0 ? (
            <div className="shot-choices">
              {choices.map(({ label, run }, i) => (
                <button
                  key={label}
                  type="button"
                  className="ui-btn ui-btn--fill"
                  aria-keyshortcuts={`${i + 1}`}
                  onClick={click(run)}
                >
                  {label}
                  <KeyHint>{`${i + 1}`}</KeyHint>
                </button>
              ))}
            </div>
          ) : null}
          {choices.length === 0 && !isOpen(line) ? (
            <span className="ui-closed">
              <Icon name="tick" />
              没有要核对的了
            </span>
          ) : null}
          {kept.length > 1 ? (
            <button
              type="button"
              className="ui-btn ui-btn--quiet"
              onClick={click(() => drop(line, n))}
            >
              不要这条
            </button>
          ) : null}
        </div>
      </div>
      <div className="shot-tools">
        <button
          type="button"
          className="ui-btn"
          disabled={!canSplit(line, caret)}
          onClick={click(() => split(line, n, caret))}
        >
          从光标处拆成两条
        </button>
        <button
          type="button"
          className="ui-btn"
          disabled={before?.shot !== line.shot}
          onClick={click(() => join(before, line, n))}
        >
          接到上一条后面
        </button>
      </div>
    </>
  );
}

export default Check;
