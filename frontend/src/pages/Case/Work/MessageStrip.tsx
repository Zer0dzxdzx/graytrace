import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { shortTime } from '../../../case/time';
import type { CaseMessage, CaseView } from '../../../case/types';
import LongText from '../../../components/LongText';
import MarkedText from '../../../components/MarkedText';
import { play, useChanged } from '../../../components/Marks/motion';
import type { CaseOriginals } from '../../../store/analysisStore';
import { hiddenParts } from '../../../utils/maskDiff';
import { tidy } from '../../../utils/tidy';
import { marksOf } from './marks';
import SeenElsewhere from './SeenElsewhere';
import Snippet from './Snippet';
import { usePerMessage } from './usePerMessage';
import { isTrick, NOT_SAFE, riskOf } from './words';

/** 超过这么多字，字就小一号 */
const LONG = 100;

/** 「截图第 2 条」。来源里写了第几条就用它：核对截图时可能去掉过几条，编号对不上 */
function pictureLabel({ n, origin }: CaseMessage): string {
  return `截图第 ${/第 (\d+) 条/.exec(origin ?? '')?.[1] ?? n} 条`;
}

/** 哪一条，什么时候发的，从哪来的 */
function From({ message: { n, time, origin } }: { message: CaseMessage }) {
  const [day, clock] = time ? shortTime(time).split(/ (?=\d+:)/) : [];
  return (
    <div className="ui-strip__from">
      <b data-focus="message" tabIndex={-1}>
        材料 {n}
      </b>
      {day ? (
        <small>
          {day} <br />
          {clock}
        </small>
      ) : null}
      {origin ? <small>{origin}</small> : null}
    </div>
  );
}

interface MessageStripProps {
  view: CaseView;
  message: CaseMessage;
  originals: CaseOriginals | null;
  onPick: (n: number) => void;
  /** 判断的按钮，和放它们的那一行 */
  children: ReactNode;
  answers: RefObject<HTMLDivElement>;
}

/** 蓝色原文块：选中那条材料的原话、系统的说明，和这条里的账号还在哪里出现。 */
function MessageStrip({ view, message, originals, onPick, children, answers }: MessageStripProps) {
  const { n, text, why, top, isFailed } = message;
  const body = useRef<HTMLDivElement>(null);
  const [wantsBare, setWantsBare] = usePerMessage(n, false);
  const hasChanged = useChanged(n);

  useLayoutEffect(() => {
    body.current!.scrollTop = 0;
    if (hasChanged)
      play(body.current!, { opacity: [0, 1], transform: ['translateY(8px)', 'none'] }, 200);
  }, [n, hasChanged]);

  const original = originals?.texts[n - 1] ?? null;
  const canBare = original !== null && original !== text;
  const isBare = canBare && wantsBare;
  const box = originals?.picture?.boxes[n - 1];
  const shown = tidy(text);

  return (
    <section
      className={`ui-strip work-strip${box ? ' work-strip--shot' : ''}`}
      aria-label={`材料 ${n} 的原话`}
    >
      <From message={message} />
      <div ref={body} className="work-text">
        <LongText key={n} className={`ui-strip__say${shown.length > LONG ? ' work-long' : ''}`}>
          {isBare ? (
            hiddenParts(original, text).map(({ text: part, changed }, i) =>
              changed ? <mark key={i}>{part}</mark> : part,
            )
          ) : (
            <MarkedText text={shown} ranges={marksOf(shown, message, view)} />
          )}
        </LongText>
        <p className="ui-strip__why">
          <b>{top || isFailed ? `${riskOf(message)}。` : NOT_SAFE}</b>
          {tidy(why)}
          {isTrick(text) ? '里面有想骗 AI 的话，系统没有照做。' : ''}
        </p>
        {isBare ? (
          <p className="work-code">打码前的原话只留在这个标签页里，没有存进案件。</p>
        ) : null}
        <SeenElsewhere view={view} message={message} onPick={onPick} />
      </div>
      {box && originals?.picture ? (
        <Snippet picture={originals.picture} box={box} label={pictureLabel(message)} />
      ) : null}
      <div ref={answers} className="ui-strip__act">
        {children}
        {canBare ? (
          <button
            type="button"
            className="ui-btn ui-btn--quiet work-bare"
            onClick={() => setWantsBare(!isBare)}
          >
            {isBare ? '看打码后' : '看打码前'}
          </button>
        ) : null}
      </div>
    </section>
  );
}

export default MessageStrip;
