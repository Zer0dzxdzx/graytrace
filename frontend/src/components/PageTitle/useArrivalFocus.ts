import { useEffect, type RefObject } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * 换页以后，刚点的链接还在顶栏，或者跟着旧页面没了，就把焦点放到新标题上：读屏软件会念出到了哪一页，
 * 按 Tab 也从正文开始。第一次打开网页时不动。
 */
export function useArrivalFocus(heading: RefObject<HTMLHeadingElement>) {
  const isFirstPage = useLocation().key === 'default';
  useEffect(() => {
    const main = heading.current!.closest('main');
    if (isFirstPage || !main || main.contains(document.activeElement)) return;
    heading.current!.focus({ preventScroll: true });
    // 只在标题刚出来时看一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
