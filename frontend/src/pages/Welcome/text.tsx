import { Fragment } from 'react';
import { parseMarked } from './content';

/** `|` 是优先换行的位置，避免中文断在词中间。 */
export function Phrases({ text }: { text: string }) {
  const parts = text.split('|');
  if (parts.length === 1) return <>{text}</>;
  return (
    <>
      {parts.map((part) => (
        // 英文词组之间的空格要放在外面，放在里面会被吃掉
        <Fragment key={part}>
          {part.startsWith(' ') && ' '}
          <span className="gt-phrase">{part.trim()}</span>
        </Fragment>
      ))}
    </>
  );
}

/** 首屏的一站：蓝字是结论引用的那几个字。 */
export function Quoted({ text }: { text: string }) {
  return (
    <>
      {parseMarked(text).map((seg, i) =>
        seg.mark === null ? seg.text : <mark key={i}>{seg.text}</mark>,
      )}
    </>
  );
}

/** 结论正文：引用原文的地方是蓝字，后面跟着它出自原文第几处。圈号和后面的标点不单独换行。 */
export function Cited({ text }: { text: string }) {
  const segs = parseMarked(text);
  return (
    <>
      {segs.map((seg, i) => {
        const punctuation = /^[，。、」）”.,)]+/;
        if (seg.mark === null)
          return <Fragment key={i}>{i ? seg.text.replace(punctuation, '') : seg.text}</Fragment>;
        // 英文和账号按词分，中文留最后两个字
        const tail = /[\w*]+$/.test(seg.text)
          ? seg.text.lastIndexOf(' ') + 1
          : seg.text.length > 4
            ? seg.text.length - 2
            : 0;
        return (
          <Fragment key={i}>
            <b>{seg.text.slice(0, tail)}</b>
            <span className="gt-nb">
              <b>{seg.text.slice(tail)}</b>
              <i className="gt-ref" aria-hidden="true">
                {seg.mark}
              </i>
              {punctuation.exec(segs[i + 1]?.text ?? '')?.[0]}
            </span>
          </Fragment>
        );
      })}
    </>
  );
}
