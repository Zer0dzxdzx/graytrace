import { useEffect, useRef, type RefObject } from 'react';
import { scrollPace } from '../../../components/Marks/motion';
import { isPhone } from '../../../components/RelationGraph/useRoom';

/** 焦点可以落在哪：材料编号、第一个答案、第二个答案、第一个误报原因、「改判」。对应元素上的 data-focus */
export type Landing = 'message' | 'first' | 'second' | 'reason' | 'again';

interface Plan {
  focus?: Landing;
}

/** 原文块露出来的不够，就翻到它那里 */
function reveal(strip: HTMLElement) {
  const { top, bottom } = strip.getBoundingClientRect();
  if (top < 0 || bottom > window.innerHeight)
    strip.scrollIntoView({ block: 'start', behavior: scrollPace() });
}

/** 等页面换好内容以后，把焦点放到该去的地方；手机上还要把原文块翻到眼前。 */
export function useLanding(page: RefObject<HTMLElement>): (plan?: Plan) => void {
  const next = useRef<Plan | null>(null);

  useEffect(() => {
    if (!next.current) return;
    const { focus } = next.current;
    next.current = null;
    if (focus)
      page
        .current!.querySelector<HTMLElement>(`[data-focus="${focus}"]`)
        ?.focus({ preventScroll: true });
    if (isPhone()) reveal(page.current!.querySelector<HTMLElement>('.work-strip')!);
  });

  return (plan = {}) => {
    next.current = plan;
  };
}
