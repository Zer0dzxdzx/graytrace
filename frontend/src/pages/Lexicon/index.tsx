import './style.css';
import { useRef, useState } from 'react';
import type { PendingCandidate } from '../../api/lexicon';
import { shortTime } from '../../case/time';
import ErrorStrip from '../../components/ErrorStrip';
import Icon from '../../components/Icon';
import LoadingPage from '../../components/LoadingPage';
import PageTitle from '../../components/PageTitle';
import Toast from '../../components/Toast';
import Zone from '../../components/Zone';
import NewWord from './NewWord';
import { preview } from './sentence';
import Terms from './Terms';
import { useLexicon, type Done, type Lexicon, type Review } from './useLexicon';

interface WaitingProps {
  pending: PendingCandidate[];
  picked?: PendingCandidate;
  log: Done[];
  isBusy: boolean;
  onPick: (slang: string) => void;
}

/** 右栏：还有哪些新词等着审，刚才处理了哪些。 */
function Waiting({ pending, picked, log, isBusy, onPick }: WaitingProps) {
  const isEmpty = pending.length === 0;
  return (
    <Zone
      title={isEmpty ? '没有待审的新词' : `${pending.length} 个新词待审`}
      toast={log.length > 0 ? <Toast key={log.length} text={log[0].text} /> : null}
      foot={
        <p className="ui-zone__note">
          {isEmpty
            ? '分析时连着大模型，才会找出词库里没有的新词，放到这里等人看。'
            : '收录后，下次分析会标出这个词，风险等级不一定变。'}
        </p>
      }
    >
      {isEmpty ? null : (
        <ol>
          {pending.map((word) => (
            <li key={word.slang}>
              <button
                type="button"
                className="ui-row ui-row--plain"
                disabled={isBusy}
                aria-current={word === picked}
                onClick={() => onPick(word.slang)}
              >
                <b>{word.slang}</b>
                <span className="ui-row__state is-waiting">{word.frequency} 次</span>
                {word.contexts.length > 0 ? <em>{preview(word.contexts[0], word.slang)}</em> : null}
              </button>
            </li>
          ))}
        </ol>
      )}
      {log.length > 0 ? (
        <>
          <h3>刚处理的</h3>
          <ul className="lex-log">
            {log.map(({ text, at }) => (
              <li key={text}>
                {text}
                <small>{shortTime(at)}</small>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Zone>
  );
}

function LexiconDesk({ pending, terms, version, log, isReviewing, review }: Lexicon) {
  const [picked, setPicked] = useState<string | null>(null);
  // 只放在内存里，关掉这一页就没了
  const [pass, setPass] = useState<string | null>(null);
  const strip = useRef<HTMLElement>(null);
  const word = pending?.find(({ slang }) => slang === picked) ?? pending?.[0];
  const isAllDone = pending?.length === 0 && log.length > 0;
  const variants = terms?.reduce((total, { aliases }) => total + aliases.length, 0) ?? 0;

  function pick(slang: string) {
    setPicked(slang);
    strip.current?.scrollIntoView({ block: 'nearest' });
  }

  async function reviewPicked(how: Review) {
    if (!pending || !word) return;
    const at = pending.indexOf(word);
    await review(word.slang, how, pass ?? undefined);
    setPicked((pending[at + 1] ?? pending[at - 1])?.slang ?? null);
    strip.current?.focus({ preventScroll: true });
  }

  return (
    <div className="ui-desk">
      <section className="ui-stage lex-stage">
        <PageTitle
          title="黑话词库"
          facts={[
            { n: terms?.length ?? 0, unit: '个词' },
            { n: variants, unit: '种变体' },
          ]}
        />
        {word || isAllDone ? (
          <section
            ref={strip}
            className={`ui-strip lex-word${word ? '' : ' is-done'}`}
            tabIndex={-1}
            aria-label="待审的新词"
          >
            {word ? (
              <NewWord
                key={word.slang}
                word={word}
                terms={terms}
                isBusy={isReviewing}
                pass={pass}
                onPass={setPass}
                onReview={reviewPicked}
              />
            ) : (
              <p>
                <Icon name="tick" />
                新词都看完了。
              </p>
            )}
          </section>
        ) : null}
        {terms ? <Terms terms={terms} version={version} log={log} /> : null}
      </section>
      {pending ? (
        <Waiting pending={pending} picked={word} log={log} isBusy={isReviewing} onPick={pick} />
      ) : null}
    </div>
  );
}

function LexiconPage() {
  const lexicon = useLexicon();
  const { pending, terms, problem, isLoading, reload } = lexicon;
  const isRead = pending !== null || terms !== null;

  if (!isRead && !problem)
    return (
      <LoadingPage hasZone title="黑话词库">
        正在加载…
      </LoadingPage>
    );
  return (
    <>
      {problem ? (
        <ErrorStrip title={problem.title} onRetry={reload} isRetrying={isLoading}>
          {problem.why}
        </ErrorStrip>
      ) : null}
      {isRead ? (
        <LexiconDesk {...lexicon} />
      ) : (
        <div className="ui-page">
          <PageTitle title="黑话词库" />
        </div>
      )}
    </>
  );
}

export default LexiconPage;
