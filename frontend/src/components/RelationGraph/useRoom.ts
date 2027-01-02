import { useLayoutEffect, useState, type RefObject } from 'react';
import type { Room } from './fit';

/** 是不是手机版的排法，和 styles/layout.css 里的断点一样 */
export const isPhone = () => window.innerWidth <= 860;
/** 量不到时（测试环境）按电脑上常见的大小 */
const USUAL: Room = { width: 956, height: 390 };

/** 画布有多大。窗口变了、原文块变高变矮都会重新量。 */
export function useRoom(ref: RefObject<HTMLElement>): Room {
  const [room, setRoom] = useState(USUAL);

  useLayoutEffect(() => {
    const element = ref.current!;
    const measure = () => {
      const width = element.clientWidth || USUAL.width;
      const height = isPhone() ? Infinity : element.clientHeight || USUAL.height;
      setRoom((old) => (old.width === width && old.height === height ? old : { width, height }));
    };
    measure();
    window.addEventListener('resize', measure);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(element);
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [ref]);

  return room;
}
