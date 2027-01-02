import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { CaseMessage } from '../../../case/types';
import { useCase } from '../../../case/useCase';
import { FAILED } from '../../../case/words';
import EmptyPage from '../../../components/EmptyPage';
import { useShortcuts } from '../../../components/KeyHint/useShortcuts';
import PageTitle from '../../../components/PageTitle';
import CaseMap from '../../../components/RelationGraph/CaseMap';
import MapLegend from '../../../components/RelationGraph/MapLegend';
import SearchBox from '../../../components/SearchBox';
import Segmented from '../../../components/Segmented';
import { routes } from '../../../routes';
import { useOriginals } from '../../../store/analysisStore';
import Answers from './Answers';
import MessageStrip from './MessageStrip';
import { NextSteps, QueueFoot } from './NextSteps';
import ObjectList from './ObjectList';
import PhoneDock from './PhoneDock';
import Queue from './Queue';
import { isIn, type Only } from './queueFilter';
import { useFinder } from './useFinder';
import { useFindKey } from './useFindKey';
import { useJudging } from './useJudging';
import { useLanding } from './useLanding';
import { useNews } from './useNews';
import { useSelection, type Look } from './useSelection';
import { describe } from './words';
import './page.css';
import './strip.css';
import './lists.css';
import './small.css';

const LOOKS: Array<{ value: Look; label: string }> = [
  { value: 'map', label: '地图' },
  { value: 'list', label: '列表' },
];

/** 列表里的上一条、下一条 */
function beside(messages: CaseMessage[], n: number, step: 1 | -1): CaseMessage | undefined {
  const at = messages.findIndex((message) => message.n === n);
  return at < 0 ? messages[0] : messages[at + step];
}

function Work() {
  const { caseId, record, view, lockedNote, isClosed } = useCase();
  const { message, look, pick, setLook } = useSelection(view);
  const originals = useOriginals(caseId);
  const [only, setOnly] = useState<Only>('all');
  const finder = useFinder(view);
  const page = useRef<HTMLDivElement>(null);
  const tools = useRef<HTMLDivElement>(null);
  const answers = useRef<HTMLDivElement>(null);
  const land = useLanding(page);
  const said = useNews(view, message);
  useFindKey(tools);

  const { counts, messages, queue } = view;
  const describeAt = useMemo(() => (n: number) => describe(messages[n - 1]), [messages]);

  function choose(n: number) {
    pick(n);
    land();
  }

  const {
    asking,
    keys,
    choose: answer,
    giveReason,
    askAgain,
    cancel,
  } = useJudging({
    message,
    isShown: isIn(only),
    onNext: pick,
    onLand: (focus) => land({ focus }),
  });
  const unread = queue.find(({ n, top, verdict }) => n !== message.n && !top && !verdict);
  const seeUnread = unread && (() => choose(unread.n));

  function step(by: 1 | -1) {
    const next = beside(queue.filter(isIn(only)), message.n, by);
    if (next) choose(next.n);
  }

  useShortcuts({
    ...keys,
    Escape: asking ? cancel : finder.match ? finder.clear : undefined,
    ArrowDown: () => step(1),
    ArrowUp: () => step(-1),
  });

  /** 在搜索框里按回车，去下一条有它的材料 */
  function goToFound() {
    const next = finder.nextFound(message.n);
    if (next) choose(next);
  }

  return (
    <div ref={page} className="ui-desk">
      <section className="ui-stage work-stage">
        <PageTitle
          title={record.title}
          closedAt={isClosed ? record.closedAt : undefined}
          facts={[
            { n: counts.messages, unit: '条材料' },
            { n: counts.risky, unit: '条可疑' },
            { n: counts.high, unit: '条高危', isRed: true },
            { n: counts.failed, unit: `条${FAILED}` },
          ]}
        />
        <div className="work-atlas">
          <div
            ref={tools}
            className="ui-tools"
            onKeyDown={(event) => {
              if (event.key === 'Enter' && event.target instanceof HTMLInputElement) goToFound();
            }}
          >
            <SearchBox label="找账号、群、链接" value={finder.query} onChange={finder.setQuery} />
            <Segmented label="怎么看" options={LOOKS} value={look} onChange={setLook} />
          </div>
          {look === 'list' ? (
            <ObjectList view={view} query={finder.query} selected={message.n} onPick={choose} />
          ) : (
            <CaseMap
              view={view}
              selected={message.n}
              match={finder.match}
              describe={describeAt}
              onPick={choose}
              legend={<MapLegend view={view} picked={finder.legend} onPick={finder.setLegend} />}
              note={finder.note}
            />
          )}
        </div>
        <MessageStrip
          view={view}
          message={message}
          originals={originals}
          onPick={choose}
          answers={answers}
        >
          <Answers
            message={message}
            asking={asking}
            lockedNote={lockedNote}
            onChoose={answer}
            onReason={giveReason}
            onAgain={askAgain}
            onCancel={cancel}
          />
        </MessageStrip>
        {/* 手机上右栏的底部离得太远，判完以后在原文块下面再给一次下一步 */}
        {counts.open === 0 ? (
          <div className="work-after">
            <NextSteps onSeeUnread={seeUnread} />
          </div>
        ) : null}
      </section>
      <Queue
        view={view}
        selected={message.n}
        only={only}
        onOnly={setOnly}
        onPick={choose}
        foot={<QueueFoot onSeeUnread={seeUnread} />}
      />
      {!lockedNote && !message.verdict ? (
        <PhoneDock message={message} answers={answers} onChoose={answer} />
      ) : null}
      <p className="ui-aside" role="status">
        {said}
      </p>
    </div>
  );
}

/** 研判：左边是地图和选中那条的原话，右边是一条条要判的。 */
function WorkPage() {
  const { view } = useCase();
  if (view.messages.length > 0) return <Work />;
  return (
    <EmptyPage
      title="这个案件里没有材料"
      actions={
        <Link className="ui-btn ui-btn--fill" to={routes.import}>
          去导入
        </Link>
      }
    >
      可能是很早以前存的，内容不全。重新导入一次就能看。
    </EmptyPage>
  );
}

export default WorkPage;
