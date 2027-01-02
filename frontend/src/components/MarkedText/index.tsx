import { Fragment } from 'react';
import type { Range } from '../../utils/marks';

/** 长的依据允许换行，短的不从中间断开 */
const KEEP_WHOLE = 20;
const PUNCTUATION = /[，。、；：？！「」（）《》…—,.;:?!()]/;

/** 白底的词和旁边的字之间留一样宽的小空，行首、行尾和标点旁边不留。复制时不会带上。 */
const Gap = () => <i className="ui-gap"> </i>;

function Plain({ text, isFirst, isLast }: { text: string; isFirst: boolean; isLast: boolean }) {
  const words = isFirst ? text.trimEnd() : isLast ? text.trimStart() : text.trim();
  if (!words) return isFirst || isLast ? null : <Gap />;
  return (
    <>
      {isFirst || PUNCTUATION.test(words[0]) ? null : <Gap />}
      {words}
      {isLast || PUNCTUATION.test(words.at(-1)!) ? null : <Gap />}
    </>
  );
}

/** 一段原话，依据用白底标出来。ranges 从前往后排，互不重叠。 */
function MarkedText({ text, ranges }: { text: string; ranges: Range[] }) {
  const starts = [0, ...ranges.map(({ end }) => end)];
  return (
    <>
      {starts.map((start, i) => {
        const mark = ranges[i];
        return (
          <Fragment key={start}>
            {ranges.length === 0 ? (
              text
            ) : (
              <Plain text={text.slice(start, mark?.start)} isFirst={i === 0} isLast={!mark} />
            )}
            {mark ? (
              <mark className={mark.end - mark.start < KEEP_WHOLE ? 'ui-whole' : undefined}>
                {text.slice(mark.start, mark.end)}
              </mark>
            ) : null}
          </Fragment>
        );
      })}
    </>
  );
}

export default MarkedText;
