import type { FalseAlarmReason } from '../../../api/cases';
import { shortTime } from '../../../case/time';
import type { CaseMessage, Verdict } from '../../../case/types';
import { FALSE_ALARM_REASONS, reasonLabel, VERDICT_WORDS } from '../../../case/words';
import Icon from '../../../components/Icon';
import KeyHint from '../../../components/KeyHint';
import { choicesFor } from './choices';

/** reason 正在问为什么是误报，again 正在改判 */
export type Asking = 'reason' | 'again' | null;

interface AnswersProps {
  message: CaseMessage;
  asking: Asking;
  /** 为什么现在不能判 */
  lockedNote: string | null;
  onChoose: (verdict: Verdict) => void;
  onReason: (reason: FalseAlarmReason) => void;
  onAgain: () => void;
  onCancel: () => void;
}

const CancelButton = ({ onCancel }: { onCancel: () => void }) => (
  <button
    type="button"
    className="ui-btn ui-btn--quiet"
    aria-keyshortcuts="Escape"
    onClick={onCancel}
  >
    <span>取消</span>
    <KeyHint>Esc</KeyHint>
  </button>
);

/** 已经判过：判成了什么，什么时候判的 */
function Judged({ message: { verdict, judgedAt, reason } }: { message: CaseMessage }) {
  const details = [judgedAt && shortTime(judgedAt), reason && reasonLabel(reason)]
    .filter(Boolean)
    .join('，');
  return (
    <p className="work-state">
      <Icon name={verdict === 'falseAlarm' ? 'cross' : 'tick'} />
      {VERDICT_WORDS[verdict!].long}
      {details ? <small>{details}</small> : null}
    </p>
  );
}

function Reasons({ onReason, onCancel }: Pick<AnswersProps, 'onReason' | 'onCancel'>) {
  return (
    <div className="work-reasons" role="group" aria-label="为什么是误报？">
      <b>为什么是误报？</b>
      {FALSE_ALARM_REASONS.map(({ value, label }, i) => (
        <button
          key={value}
          type="button"
          className="ui-btn"
          data-focus={i === 0 ? 'reason' : undefined}
          aria-keyshortcuts={String(i + 1)}
          onClick={() => onReason(value)}
        >
          {label}
          <KeyHint>{String(i + 1)}</KeyHint>
        </button>
      ))}
      <CancelButton onCancel={onCancel} />
    </div>
  );
}

/** 蓝块最下面一行：还没判就问，判过就写结果，不能判就说为什么。 */
function Answers({
  message,
  asking,
  lockedNote,
  onChoose,
  onReason,
  onAgain,
  onCancel,
}: AnswersProps) {
  if (message.verdict && asking === null) {
    return (
      <>
        <Judged message={message} />
        {lockedNote ? (
          <p className="ui-hint">{lockedNote}</p>
        ) : (
          <button
            type="button"
            className="ui-btn ui-btn--quiet"
            data-focus="again"
            onClick={onAgain}
          >
            改判
          </button>
        )}
      </>
    );
  }
  if (asking === 'reason') return <Reasons onReason={onReason} onCancel={onCancel} />;
  return (
    <>
      {choicesFor(message).map(({ label, verdict }, i) => (
        <button
          key={verdict}
          type="button"
          className={`ui-btn${i === 0 ? ' ui-btn--fill' : ''}`}
          data-focus={i === 0 ? 'first' : 'second'}
          aria-keyshortcuts={String(i + 1)}
          disabled={lockedNote !== null}
          onClick={() => onChoose(verdict)}
        >
          {label}
          <KeyHint>{String(i + 1)}</KeyHint>
        </button>
      ))}
      {lockedNote ? <p className="ui-hint">{lockedNote}</p> : null}
      {asking === 'again' ? <CancelButton onCancel={onCancel} /> : null}
    </>
  );
}

export default Answers;
