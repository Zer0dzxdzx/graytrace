import { useEffect, useRef, type PointerEvent, type RefObject } from 'react';

/** 按住鼠标拖动画布。手指和触控板用浏览器自己的滚动。 */
export function usePan(scroller: RefObject<HTMLElement>) {
  const drag = useRef<{ x: number; y: number; hasMoved: boolean } | null>(null);

  function move(event: PointerEvent) {
    // 在画布外面松的手，回来时就不再拖了
    if (event.buttons === 0) drag.current = null;
    const from = drag.current;
    if (!from) return;
    const [dx, dy] = [event.clientX - from.x, event.clientY - from.y];
    if (!from.hasMoved && Math.hypot(dx, dy) < 5) return;
    if (!from.hasMoved) event.currentTarget.setPointerCapture(event.pointerId);
    scroller.current!.scrollLeft -= dx;
    scroller.current!.scrollTop -= dy;
    drag.current = { x: event.clientX, y: event.clientY, hasMoved: true };
  }

  function end() {
    // 点击事件在松开之后才来，等它过去再清掉
    setTimeout(() => {
      drag.current = null;
    });
  }

  return {
    onPointerDown: (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button === 0)
        drag.current = { x: event.clientX, y: event.clientY, hasMoved: false };
    },
    onPointerMove: move,
    onPointerUp: end,
    onPointerCancel: end,
    /** 拖完松手不算点了一下 */
    hasDragged: () => drag.current?.hasMoved ?? false,
  };
}

/** 按住 Ctrl 滚动，或者在触控板上双指捏合：放大、缩小图，不放大整个网页。 */
export function usePinch(scroller: RefObject<HTMLElement>, zoom: (isCloser: boolean) => void) {
  const latest = useRef(zoom);
  useEffect(() => {
    latest.current = zoom;
  });
  useEffect(() => {
    const element = scroller.current!;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      latest.current(event.deltaY < 0);
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [scroller]);
}
