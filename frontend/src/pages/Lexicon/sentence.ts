/** 服务器只留新词前后各 30 个字，长的句子会被截断 */
const CLIP = 30;
/** 列表里只有一行，新词前面最多留这么多字 */
const LEAD = 8;
const DOTS_BEFORE = /^(?:\.{2,}|…)+/;
const DOTS_AFTER = /(?:\.{2,}|…)+$/;

/** 新词出现的那句话。整句的照写，哪头被截断了就在哪头加一个省略号。 */
export function sentence(context: string, word: string): string {
  const text = context.replace(DOTS_BEFORE, '').replace(DOTS_AFTER, '').trim();
  const at = text.indexOf(word);
  const isCutBefore = DOTS_BEFORE.test(context) || at >= CLIP;
  const isCutAfter =
    DOTS_AFTER.test(context) || (at >= 0 && text.length - at - word.length >= CLIP);
  return `${isCutBefore ? '…' : ''}${text}${isCutAfter ? '…' : ''}`;
}

/** 列表里的一行：从新词前面几个字写起，不然长句子里看不到它。 */
export function preview(context: string, word: string): string {
  const text = sentence(context, word);
  const at = text.indexOf(word);
  return at > LEAD ? `…${text.slice(at - LEAD)}` : text;
}
