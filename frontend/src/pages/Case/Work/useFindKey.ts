import { useEffect, type RefObject } from 'react';

/** Ctrl+F 先跳到搜索框；已经在框里，或者正在别处打字，就让浏览器自己查找。 */
export function useFindKey(tools: RefObject<HTMLElement>) {
  useEffect(() => {
    function press(event: KeyboardEvent) {
      const isFind =
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'f';
      if (!isFind || (event.target instanceof Element && event.target.matches('input, textarea')))
        return;
      event.preventDefault();
      tools.current!.querySelector('input')!.focus();
    }
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [tools]);
}
