import { create } from 'zustand';
import type { BatchItem } from '../../case/useCreateCase';
import { blankNote, parseText, problemsOf } from './batch';

interface Draft {
  text: string;
  /** 这批从哪来的，可以不填 */
  origin: string;
  /** 选了 JSON 文件时，框里列出读到的内容，不显示 text */
  file: { name: string; items: BatchItem[] } | null;
}

/** 还没分析的内容。只在内存里：去别的页看一眼再回来还在，刷新就没了。 */
export const useDraft = create<Draft>(() => ({ text: '', origin: '', file: null }));

/** 接在已经贴的后面 */
export function addText(text: string) {
  useDraft.setState(({ text: now }) => ({
    text: now.trim() ? `${now.trimEnd()}\n${text}` : text,
    file: null,
  }));
}

/** 分析完了，把这一批拿掉。文件后面还有没分析的文字，就留着 */
export function clearDraft() {
  useDraft.setState(({ file }) => ({ origin: '', ...(file ? { file: null } : { text: '' }) }));
}

/** 整批的出处加上第几条。自己写了出处的不动 */
const withOrigin = (items: BatchItem[], from: string) =>
  from ? items.map((item, i) => ({ origin: `${from}，第 ${i + 1} 条`, ...item })) : items;

/** 框里的内容分成了哪几条，能不能开始。 */
export function useDraftItems() {
  const { text, file, origin } = useDraft();
  const parsed = parseText(text);
  const items = withOrigin(file?.items ?? parsed.items, origin.trim());
  const problems = problemsOf(items);
  return {
    items,
    problems,
    blankNote: blankNote(items),
    isBrokenJson: !file && parsed.isBrokenJson,
    isChatLog: !file && parsed.isChatLog,
    isReady: items.length > 0 && problems.length === 0,
  };
}
