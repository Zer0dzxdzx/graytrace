import { useEffect, useState, type RefObject } from 'react';
import type { CaseMessage, Verdict } from '../../../case/types';
import { choicesFor } from './choices';

/** 原文块里的按钮是不是在屏幕外面 */
function useIsAway(answers: RefObject<HTMLElement>): boolean {
  const [isAway, setAway] = useState(false);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(([{ isIntersecting }]) => setAway(!isIntersecting));
    observer.observe(answers.current!);
    return () => observer.disconnect();
  }, [answers]);
  return isAway;
}

interface PhoneDockProps {
  message: CaseMessage;
  /** 原文块里放按钮的那一行 */
  answers: RefObject<HTMLElement>;
  onChoose: (verdict: Verdict) => void;
}

/** 手机上往下翻列表和地图时，两个答案贴着屏幕底边，不用翻回去。 */
function PhoneDock({ message, answers, onChoose }: PhoneDockProps) {
  if (!useIsAway(answers)) return null;
  return (
    <div className="work-dock" role="group" aria-label={`判断材料 ${message.n}`}>
      <b>材料 {message.n}</b>
      {choicesFor(message).map(({ label, verdict }, i) => (
        <button
          key={verdict}
          type="button"
          className={`ui-btn${i === 0 ? ' ui-btn--fill' : ''}`}
          onClick={() => onChoose(verdict)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export default PhoneDock;
