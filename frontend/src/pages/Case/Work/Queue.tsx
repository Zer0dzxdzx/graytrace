import { useEffect, useRef, type ReactNode } from 'react';
import type { CaseSnapshot } from '../../../api/cases';
import CaseToast from '../../../case/CaseToast';
import { blankInputs, mergedMessages } from '../../../case/buildCase';
import type { CaseMessage, CaseView } from '../../../case/types';
import { FAILED, missedWords } from '../../../case/words';
import Details from '../../../components/Details';
import Icon from '../../../components/Icon';
import RiskTag from '../../../components/RiskTag';
import Zone from '../../../components/Zone';
import { riskTypeLabel } from '../../../constants/colors';
import { tidy } from '../../../utils/tidy';
import FilterTabs from './FilterTabs';
import { isIn, MANY, queueTabs, type Only } from './queueFilter';
import { stateOf } from './words';

interface RowProps {
  message: CaseMessage;
  isPicked: boolean;
  /** 整个列表只占一个 Tab 位，上下键换行 */
  isStop: boolean;
  onPick: (n: number) => void;
}

function Row({ message, isPicked, isStop, onPick }: RowProps) {
  const { n, top, peer, clue, verdict, text } = message;
  const reason = peer ? `和材料 ${peer} 同一个号` : clue;
  const note = top ? `材料 ${n}` : reason;
  return (
    <li>
      <button
        type="button"
        className={`ui-row${top ? '' : ' ui-row--plain'}`}
        data-n={n}
        tabIndex={isStop ? 0 : -1}
        aria-current={isPicked}
        onClick={() => onPick(n)}
      >
        {top ? <RiskTag level={top.riskLevel} isInRow /> : null}
        <b>
          {top ? riskTypeLabel(top.riskType) : `材料 ${n}`}
          {note ? <small>{note}</small> : null}
        </b>
        <span className={`ui-row__state${verdict ? '' : ' is-waiting'}`}>
          {verdict ? <Icon name={verdict === 'falseAlarm' ? 'cross' : 'tick'} /> : null}
          {stateOf(message)}
        </span>
        <em>{tidy(text)}</em>
      </button>
    </li>
  );
}

/** 放进来的和材料不一定一样多，写清楚少了的那几条去了哪。 */
function NotListed({ snapshot }: { snapshot: CaseSnapshot }) {
  const merged = mergedMessages(snapshot);
  const blank = blankInputs(snapshot);
  return (
    <>
      {merged.length > 0 ? (
        <Details label={`重复 ${merged.length} 条，已合并`}>
          <ul className="work-merged">
            {merged.map(({ input, into }) => (
              <li key={input}>
                放进来的第 {input} 条，和材料 {into} 一字不差
              </li>
            ))}
          </ul>
        </Details>
      ) : null}
      {blank.length > 0 ? (
        <Details label={`空白 ${blank.length} 条，没有分析`}>
          <ul className="work-merged">
            {blank.map((input) => (
              <li key={input}>放进来的第 {input} 条没有能看见的字</li>
            ))}
          </ul>
        </Details>
      ) : null}
    </>
  );
}

/** 选中的那行不在眼前就滚过去，只滚这一栏。键盘正停在列表里时，焦点也跟过去。 */
function useFollow(selected: number) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = list.current!.querySelector<HTMLElement>(`[data-n="${selected}"]`);
    const scroller = list.current!.parentElement!;
    if (!row) return;
    const [view, box] = [scroller.getBoundingClientRect(), row.getBoundingClientRect()];
    if (box.top < view.top) scroller.scrollTop -= view.top - box.top;
    else if (box.bottom > view.bottom) scroller.scrollTop += box.bottom - view.bottom;
    if (list.current!.contains(document.activeElement)) row.focus({ preventScroll: true });
  }, [selected]);
  return list;
}

interface QueueProps {
  view: CaseView;
  selected: number;
  only: Only;
  onOnly: (only: Only) => void;
  onPick: (n: number) => void;
  foot: ReactNode;
}

/** 右栏：要判的风险按先后排好，下面是没分析成的，最后是系统没发现风险的，抽查用。 */
function Queue({ view, selected, only, onOnly, onPick, foot }: QueueProps) {
  const { queue, counts, snapshot } = view;
  const list = useFollow(selected);
  const shown = queue.filter(isIn(only));
  const risky = shown.filter(({ top }) => top);
  const failed = shown.filter(({ isFailed }) => isFailed);
  const calm = shown.filter(({ top, isFailed }) => !top && !isFailed);
  const stop = shown.some(({ n }) => n === selected) ? selected : shown[0]?.n;
  const rows = (messages: CaseMessage[]) => (
    <ol>
      {messages.map((message) => (
        <Row
          key={message.n}
          message={message}
          isPicked={message.n === selected}
          isStop={message.n === stop}
          onPick={onPick}
        />
      ))}
    </ol>
  );

  const calmTitle = counts.missed > 0 ? missedWords(counts.missed) : '没发现风险';
  const noRisk = counts.failed > 0 ? `${counts.failed} 条${FAILED}` : calmTitle;
  const top =
    queue.length > MANY ? (
      <FilterTabs label="只看" tabs={queueTabs(queue)} value={only} onChange={onOnly} />
    ) : null;

  return (
    <Zone
      title={counts.risky > 0 ? `${counts.risky} 条风险` : noRisk}
      top={top}
      toast={<CaseToast isSilent />}
      foot={foot}
    >
      <div ref={list}>
        <NotListed snapshot={snapshot} />
        {risky.length > 0 ? rows(risky) : null}
        {failed.length > 0 ? (
          <>
            <h3>{FAILED}的，要人工看一遍</h3>
            {rows(failed)}
          </>
        ) : null}
        {calm.length > 0 ? (
          <>
            <h3>系统没发现风险的，抽查一下</h3>
            {rows(calm)}
          </>
        ) : null}
        {shown.length === 0 ? <p className="ui-none work-none">这里没有了。</p> : null}
      </div>
    </Zone>
  );
}

export default Queue;
