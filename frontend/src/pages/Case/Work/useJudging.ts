import { useNavigate } from 'react-router-dom';
import type { FalseAlarmReason } from '../../../api/cases';
import { nextAfter } from '../../../case/buildCase';
import type { CaseMessage, Verdict } from '../../../case/types';
import { useCase } from '../../../case/useCase';
import { FALSE_ALARM_REASONS } from '../../../case/words';
import { routes } from '../../../routes';
import type { Asking } from './Answers';
import { choicesFor } from './choices';
import type { Landing } from './useLanding';
import { usePerMessage } from './usePerMessage';

interface JudgingOptions {
  message: CaseMessage;
  /** 右栏正在看的那几条，判完先去它们里面的下一条 */
  isShown: (message: CaseMessage) => boolean;
  /** 换到另一条 */
  onNext: (n: number) => void;
  onLand: (focus: Landing) => void;
}

interface Judging {
  asking: Asking;
  /** 现在按 1、2、3、4 各是什么，和按钮上写的一样。不能判时是空的 */
  keys: Record<string, () => void>;
  choose: (verdict: Verdict) => void;
  giveReason: (reason: FalseAlarmReason) => void;
  askAgain: () => void;
  cancel: () => void;
}

/** 判断一条材料：误报先问原因，判完自己换到下一条，全看完就去处置。改判以后留在原地，看得见改成了什么。 */
export function useJudging({ message, isShown, onNext, onLand }: JudgingOptions): Judging {
  const { caseId, view, judge, lockedNote } = useCase();
  const navigate = useNavigate();
  const [asking, setAsking] = usePerMessage<Asking>(message.n, null);

  function ask(next: Asking, focus: Landing) {
    setAsking(next);
    onLand(focus);
  }

  function goOn() {
    const next = nextAfter(view, message.n, isShown);
    // 没分析成的、没看过的不催着看，留在原地，右栏底部会问
    const { open, failed, unread } = view.counts;
    const isLast = open + failed + unread === 1;
    if (next) onNext(next.n);
    else if (isLast) navigate(routes.actions(caseId));
  }

  function settle(verdict: Verdict, reason?: FalseAlarmReason) {
    const isFirst = !message.verdict;
    const isDone = judge(message.id, verdict, reason);
    ask(null, isFirst ? 'message' : 'again');
    if (isFirst && isDone) goOn();
  }

  const choose = (verdict: Verdict) =>
    verdict === 'falseAlarm' ? ask('reason', 'reason') : settle(verdict);
  const giveReason = (reason: FalseAlarmReason) => settle('falseAlarm', reason);

  function keysNow(): Judging['keys'] {
    if (lockedNote || (message.verdict && !asking)) return {};
    const answers =
      asking === 'reason'
        ? FALSE_ALARM_REASONS.map(
            ({ value }) =>
              () =>
                giveReason(value),
          )
        : choicesFor(message).map(
            ({ verdict }) =>
              () =>
                choose(verdict),
          );
    return Object.fromEntries(answers.map((answer, i) => [i + 1, answer]));
  }

  return {
    asking,
    keys: keysNow(),
    choose,
    giveReason,
    askAgain: () => ask('again', 'first'),
    cancel: () => ask(null, message.verdict ? 'again' : 'second'),
  };
}
