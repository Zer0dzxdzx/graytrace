import { useEffect, useRef, useState } from 'react';
import type { CaseMessage, CaseView } from '../../../case/types';
import { leftWords, VERDICT_WORDS } from '../../../case/words';
import { describe } from './words';

/** 哪一条的判断变了：「材料 3 已确认风险」「材料 3 的判断撤销了」 */
function changeBetween(old: CaseView, view: CaseView): string | undefined {
  const changed = view.messages.find(
    ({ verdict, reason }, i) =>
      verdict !== old.messages[i].verdict || reason !== old.messages[i].reason,
  );
  return (
    changed &&
    `材料 ${changed.n} ${changed.verdict ? VERDICT_WORDS[changed.verdict].long : '的判断撤销了'}`
  );
}

/** 说给读屏听的一句：刚才判了什么、撤销了什么，现在看的是哪一条。 */
export function useNews(view: CaseView, message: CaseMessage): string {
  const [said, setSaid] = useState('');
  const before = useRef({ view, n: message.n });

  useEffect(() => {
    const old = before.current;
    before.current = { view, n: message.n };
    const done = changeBetween(old.view, view);
    const isMoved = old.n !== message.n;
    if (!done && !isMoved) return;
    const left = view.counts.open === 0 && leftWords(view.counts);
    const next = isMoved ? `现在是${describe(message)}` : left && `风险都判完了，还有 ${left}`;
    setSaid([done, next].filter(Boolean).join('。'));
  }, [view, message]);

  return said;
}
