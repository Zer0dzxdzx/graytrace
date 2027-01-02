import { useEffect, useRef, useState } from 'react';

interface Incoming {
  onFile: (file: File) => void;
  onText: (text: string) => void;
}

const isField = (target: EventTarget | null) =>
  target instanceof Element && target.closest('input, textarea') !== null;
const hasFile = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;

/** 整页都能粘贴、能拖文件进来。返回 true = 文件正拖在页面上方。 */
export function useIncoming({ onFile, onText }: Incoming): boolean {
  const [isDragging, setDragging] = useState(false);
  const latest = useRef({ onFile, onText });
  useEffect(() => {
    latest.current = { onFile, onText };
  });

  useEffect(() => {
    const stop = new AbortController();
    const { signal } = stop;

    window.addEventListener(
      'paste',
      (event) => {
        const file = event.clipboardData?.files[0];
        const text = event.clipboardData?.getData('text/plain') ?? '';
        // 有的系统复制文件时，会顺便把文件名当文字放进来
        const isText = text.trim() !== '' && text !== file?.name;
        if (isText && isField(event.target)) return;
        if (isText) latest.current.onText(text);
        else if (file) latest.current.onFile(file);
        else return;
        event.preventDefault();
      },
      { signal },
    );

    window.addEventListener(
      'dragover',
      (event) => {
        if (!hasFile(event)) return;
        event.preventDefault();
        setDragging(true);
      },
      { signal },
    );
    window.addEventListener(
      'dragleave',
      (event) => {
        // 没有下一个元素，就是拖出窗口了
        if (event.relatedTarget === null) setDragging(false);
      },
      { signal },
    );
    window.addEventListener(
      'drop',
      (event) => {
        setDragging(false);
        const file = event.dataTransfer?.files[0];
        if (!file) return;
        event.preventDefault();
        latest.current.onFile(file);
      },
      { signal },
    );
    return () => stop.abort();
  }, []);

  return isDragging;
}
