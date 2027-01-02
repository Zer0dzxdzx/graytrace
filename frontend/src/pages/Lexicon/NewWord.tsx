import { useState } from 'react';
import type { MainTerm, PendingCandidate } from '../../api/lexicon';
import KeyHint from '../../components/KeyHint';
import { useShortcuts } from '../../components/KeyHint/useShortcuts';
import MarkedText from '../../components/MarkedText';
import { findWords } from '../../utils/marks';
import MergeForm from './MergeForm';
import ReviewForm, { type Gate } from './ReviewForm';
import { sentence } from './sentence';
import type { Review } from './useLexicon';

type Step = Review['action'];

interface NewWordProps extends Gate {
  word: PendingCandidate;
  /** 没读出来是 null，就先不能并 */
  terms: MainTerm[] | null;
}

function dayOf(value: string): string {
  const day = new Date(value);
  return `${day.getMonth() + 1} 月 ${day.getDate()} 日`;
}

/** 一句用到这个词的原话，词标出来 */
function Said({ text, slang }: { text: string; slang: string }) {
  return (
    <p className="lex-said">
      <MarkedText text={text} ranges={findWords(text, [slang])} />
    </p>
  );
}

/** 三个按钮。last：刚才取消的那个，焦点回到它上面 */
function Choices({
  last,
  canMerge,
  onPick,
}: {
  last: Step | null;
  canMerge: boolean;
  onPick: (step: Step) => void;
}) {
  useShortcuts({ 1: () => onPick('accept'), 2: () => onPick('reject') });
  return (
    <div className="ui-strip__act">
      <button
        type="button"
        className="ui-btn ui-btn--fill"
        autoFocus={last === 'accept'}
        aria-keyshortcuts="1"
        onClick={() => onPick('accept')}
      >
        收录<KeyHint>1</KeyHint>
      </button>
      <button
        type="button"
        className="ui-btn"
        autoFocus={last === 'merge'}
        disabled={!canMerge}
        onClick={() => onPick('merge')}
      >
        并到已有的词
      </button>
      <button
        type="button"
        className="ui-btn"
        autoFocus={last === 'reject'}
        aria-keyshortcuts="2"
        onClick={() => onPick('reject')}
      >
        不收<KeyHint>2</KeyHint>
      </button>
    </div>
  );
}

function RejectForm({ slang, ...rest }: Gate & { slang: string; onClose: () => void }) {
  const [reason, setReason] = useState('');
  return (
    <ReviewForm
      question={`不收「${slang}」？`}
      how={{ action: 'reject', reason }}
      confirm="确定不收"
      {...rest}
    >
      <label className="lex-field">
        原因
        <input
          type="text"
          autoFocus
          placeholder="可以不填"
          value={reason}
          onChange={({ target }) => setReason(target.value)}
        />
      </label>
    </ReviewForm>
  );
}

/** 蓝块里的一个新词：在哪句话里出现，收不收。案件按访客分开时，服务器不存原话。 */
function NewWord({ word, terms, ...gate }: NewWordProps) {
  const { slang, frequency, lastSeen, contexts } = word;
  const [step, setStep] = useState<Step | null>(null);
  const [last, setLast] = useState<Step | null>(null);
  const form = {
    ...gate,
    onClose: () => {
      setLast(step);
      setStep(null);
    },
  };

  return (
    <>
      <div className="ui-strip__from">
        <b>新词</b>
        <small>
          <span>出现 {frequency} 次</span>
          <span>{dayOf(lastSeen)}</span>
        </small>
      </div>
      <div>
        <h2>{slang}</h2>
        {contexts.map((context, i) => (
          <Said key={i} text={sentence(context, slang)} slang={slang} />
        ))}
        {contexts.length === 0 ? (
          <p className="lex-unsaid">没有存原话，因为这一页大家都看得到。</p>
        ) : null}
      </div>
      {step === null ? <Choices last={last} canMerge={terms !== null} onPick={setStep} /> : null}
      {step === 'accept' ? (
        <ReviewForm
          question={`收录「${slang}」？收了以后不能撤销。`}
          how={{ action: 'accept' }}
          confirm="确定收录"
          keyHint="1"
          {...form}
        />
      ) : null}
      {step === 'merge' && terms ? <MergeForm slang={slang} terms={terms} {...form} /> : null}
      {step === 'reject' ? <RejectForm slang={slang} {...form} /> : null}
    </>
  );
}

export default NewWord;
