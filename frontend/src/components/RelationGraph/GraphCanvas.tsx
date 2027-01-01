import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { canMove, play, scrollPace, watchScenes } from '../Marks/motion';
import { isLaid, layTiming, markLaid } from './firstLay';
import { focusOrder, layoutMap, ROW_GAP, TALL_BELOW, type MapLayout, type MapSource } from './layout';
import type { MapModel } from './model';
import TransitMap from './TransitMap';
import type { PickKind, PickView } from './usePick';

/** 还没量到宽度时（测试环境、第一次渲染）先按电脑版的常见宽度排 */
const DEFAULT_WIDTH = 940;
const ZOOM_STEP = 1.25;
const MAX_ZOOM = 2;
const MIN_ZOOM = 0.1;
/** 手机上材料多的时候先画前几条，选中的那条总会画出来 */
const TALL_LIMIT = 8;

/** 露出整行以后，再多露一点下一行，看得出还能往下滚 */
const ROW_PEEK = 8;

/** 缩放和移动画面用的时间 */
const GLIDE_MS = 250;

/** 样式表里给画布定的最大高度。读不到（测试环境、手机）就是 0 */
const roomOf = (element: HTMLElement) => parseFloat(getComputedStyle(element).maxHeight) || 0;

interface GraphCanvasProps {
  model: MapModel;
  sources: MapSource[];
  view: PickView | null;
  onPick: (kind: PickKind, id: string) => void;
  legend: ReactNode;
}

function GraphCanvas({ model, sources, view, onPick, legend }: GraphCanvasProps) {
  const frame = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const [windowHeight, setWindowHeight] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [overflows, setOverflows] = useState(false);
  /** 画布最多能有多高 */
  const [room, setRoom] = useState(0);
  /** 画布下边还藏着几条材料 */
  const [below, setBelow] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [focused, setFocused] = useState('');

  useLayoutEffect(() => {
    const element = frame.current!;
    const measure = () => {
      setWidth(element.clientWidth || DEFAULT_WIDTH);
      setWindowHeight(window.innerHeight);
    };
    measure();
    window.addEventListener('resize', measure);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(element);
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, []);

  // 缩小时按更宽的画布重新排，一行放得下更多材料，看全图时才不会缩成细细一条
  const isTall = width < TALL_BELOW;
  const mapWidth = isTall ? width : width / Math.min(1, zoom);
  const whole = useMemo(() => layoutMap(sources, mapWidth), [sources, mapWidth]);
  const folded = isTall && !showAll && sources.length > TALL_LIMIT + 1;
  const layout = useMemo(
    () => (folded ? layoutMap(sources.filter((source, i) => i < TALL_LIMIT || view?.numbers.has(source.number)), mapWidth) : whole),
    [folded, mapWidth, sources, view, whole],
  );

  /** 这一次重画是不是因为点选了别的 */
  const pickedKey = view ? `${view.kind}:${view.id}` : '';
  const lastPick = useRef(pickedKey);
  const picking = lastPick.current !== pickedKey;

  /* ---- 新分析的图第一次露面时铺一遍线。画面外的不算露面，等滚到了再铺 ---- */

  const analysisId = model.data.cleanIntels[0]?.id ?? '';
  const isFresh = useRef(false);
  /** wait：线先收着，等图大半进了屏幕；lay：正在铺；done：画好的图 */
  const [laying, setLaying] = useState<'wait' | 'lay' | 'done'>('done');
  // 线还没铺完就点了别的：整张图立刻画完，只画新选中的那一段
  const timing = useMemo(() => (laying !== 'done' && !picking ? layTiming(layout) : undefined), [laying, picking, layout]);

  useLayoutEffect(() => {
    const element = frame.current!;
    // 开发模式里每个 effect 会先跑一遍、清掉、再跑一遍，第二遍要接着铺，所以用 isFresh 记着
    isFresh.current ||= !isLaid(analysisId);
    if (!canMove() || !isFresh.current) return undefined;
    let mounted = false;
    // 手机上的图比一屏还高，露出四成就开始
    const unwatch = watchScenes([element], (_, cue) => {
      if (!isFresh.current) return;
      const show = () => setLaying(cue === 'ready' ? 'wait' : cue === 'run' ? 'lay' : 'done');
      // 滚动时马上换上，不然图会先闪一下画完的样子
      if (mounted) flushSync(show);
      else show();
    }, { part: 0.4 });
    mounted = true;
    return unwatch;
  }, [analysisId]);

  // 铺完的时刻由动画自己说了算，电脑再慢也不会从中间切断。铺完才算铺过，中途滚走或换页，下次从头铺
  useLayoutEffect(() => {
    if (laying !== 'lay') return undefined;
    let left = false;
    void Promise.allSettled(frame.current!.getAnimations({ subtree: true }).map(({ finished }) => finished)).then(() => {
      if (left) return;
      markLaid(analysisId);
      isFresh.current = false;
      setLaying('done');
    });
    return () => { left = true; };
  }, [laying, analysisId]);

  const order = useMemo(() => focusOrder(layout), [layout]);
  const focusKey = order.includes(focused) ? focused : order[0] ?? '';

  /* ---- 只露出整行，下面还有的写清楚有几条 ---- */

  useLayoutEffect(() => setRoom(roomOf(scroller.current!)), [isTall, width, windowHeight]);

  /** 图比画布高时，露出整数行要多高；放得下就不管 */
  const cutAt = useMemo(() => {
    const scale = width / layout.width;
    if (isTall || !room || layout.height * scale <= room) return undefined;
    // 一行就比画布高的时候没法露整行，用满画布
    const lastWhole = layout.rows.filter((bottom) => bottom * scale + ROW_PEEK <= room).pop();
    return Math.floor(lastWhole ? lastWhole * scale + ROW_PEEK : room);
  }, [isTall, layout, width, room]);

  const countBelow = useCallback(() => {
    const { scrollTop, clientHeight, scrollHeight } = scroller.current!;
    const seen = (scrollTop + clientHeight) * (layout.height / scrollHeight);
    setBelow(new Set(layout.messages.filter(({ from }) => from[1] > seen).map(({ number }) => number)).size);
  }, [layout]);

  /** 画布里这个高度所在的那一行，从哪里开始 */
  const rowTop = useCallback((y: number) => {
    const scale = scroller.current!.scrollHeight / layout.height;
    const above = layout.rows.filter((bottom) => bottom * scale <= y).pop();
    return above ? (above + ROW_GAP) * scale : 0;
  }, [layout]);

  function scrollOn() {
    const element = scroller.current!;
    const end = element.scrollTop + element.clientHeight;
    // 从没看全的那一行开始。一行就比画布高时，接着往下看
    const next = rowTop(end) > element.scrollTop + 1 ? rowTop(end) : end;
    element.scrollTo({ top: below > 0 ? next : 0, behavior: scrollPace() });
  }

  /* ---- 画面变了以后，从原来的位置滑到新的位置。滚动位置和大小立刻就是新的，只有画面慢慢跟上 ---- */

  const glide = useRef<Animation | null>(null);

  /** 离画面中间最近的那条材料现在在哪、一格多大。上一次还没滑完，就从半路的样子算起 */
  const look = useCallback(() => {
    if (!canMove()) return null;
    const box = svg.current!.getBoundingClientRect();
    const view = scroller.current!.getBoundingClientRect();
    const scale = box.width / layout.width;
    const spots = layout.messages.map(({ number, from }) => ({ number, x: box.left + from[0] * scale, y: box.top + from[1] * scale }));
    const away = ({ x, y }: { x: number; y: number }) => Math.hypot(x - (view.left + view.right) / 2, y - (view.top + view.bottom) / 2);
    return { scale, ...spots.reduce((best, spot) => (away(spot) < away(best) ? spot : best)) };
  }, [layout]);

  type Look = ReturnType<typeof look>;
  const glideFrom = useCallback((old: Look, { width: units, messages }: MapLayout) => {
    const message = old && messages.find(({ number }) => number === old.number);
    if (!old || !message) return;
    glide.current?.cancel();
    const box = svg.current!.getBoundingClientRect();
    const grow = (old.scale * units) / box.width;
    const [x, y] = message.from;
    const [dx, dy] = [old.x - box.left - x * old.scale, old.y - box.top - y * old.scale];
    // 动整张图，不动图里面的那一组：浏览器把画好的图直接拉大缩小，不用每一帧重画所有的线和字
    glide.current = play(svg.current!, { transform: [`translate(${dx}px, ${dy}px) scale(${grow})`, 'translate(0, 0) scale(1)'] }, GLIDE_MS);
  }, []);

  /* ---- 缩放：以当前看到的中心为准 ---- */

  const center = useRef<[number, number] | null>(null);
  const oldLook = useRef<Look>(null);
  function zoomTo(next: number) {
    const { scrollLeft, scrollTop, clientWidth, clientHeight, scrollWidth, scrollHeight } = scroller.current!;
    oldLook.current = look();
    center.current = [(scrollLeft + clientWidth / 2) / scrollWidth, (scrollTop + clientHeight / 2) / scrollHeight];
    setZoom(Math.min(MAX_ZOOM, next));
  }
  /** 刚好放得下整张图的比例，不超过原大。手机上图跟着页面一起滚，不用缩小 */
  function fitZoom() {
    let next = 1;
    if (isTall || !room) return next;
    while (next > MIN_ZOOM && layoutMap(sources, width / next).height * next > room) next /= 1.1;
    return next;
  }
  // 从小往大放时在原大停一下
  const zoomIn = () => zoomTo(zoom < 1 ? Math.min(1, zoom * ZOOM_STEP) : zoom * ZOOM_STEP);
  const zoomOut = () => zoomTo(Math.max(fitZoom(), zoom / ZOOM_STEP));
  const fit = () => zoomTo(fitZoom());

  useLayoutEffect(() => {
    const element = scroller.current!;
    if (center.current) {
      element.scrollLeft = center.current[0] * element.scrollWidth - element.clientWidth / 2;
      element.scrollTop = center.current[1] * element.scrollHeight - element.clientHeight / 2;
      center.current = null;
      glideFrom(oldLook.current, layout);
    }
    setOverflows(element.scrollHeight > element.clientHeight + 1 || element.scrollWidth > element.clientWidth + 1);
    countBelow();
  }, [zoom, layout, cutAt, countBelow, glideFrom]);

  // 按住 Ctrl 滚动，或在触控板上双指捏合
  const onPinch = useRef<(delta: number) => void>(() => {});
  onPinch.current = (delta) => (delta < 0 ? zoomIn() : zoomOut());
  useEffect(() => {
    const element = scroller.current!;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      onPinch.current(event.deltaY);
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, []);

  /* ---- 选中的东西不在画面里时，滚到它那一行。只滚图，不滚页面 ---- */

  useEffect(() => {
    lastPick.current = pickedKey;
    if (picking && laying !== 'done') {
      markLaid(analysisId);
      isFresh.current = false;
      setLaying('done');
    }
    const element = scroller.current!;
    const item = element.querySelector('[aria-pressed="true"]') ?? element.querySelector('[data-lit="true"]') ?? element.querySelector('[data-marked="true"]');
    if (!item) return;
    const old = picking ? look() : null;
    const [from, across] = [element.scrollTop, element.scrollLeft];
    const [box, target] = [element.getBoundingClientRect(), item.getBoundingClientRect()];
    if (target.top < box.top || target.bottom > box.bottom) {
      const start = rowTop(element.scrollTop + target.top - box.top);
      const end = element.scrollTop + target.bottom - box.top;
      // 这一行太高，从头放不下选中的东西时，把它放在中间
      element.scrollTop = end - start <= element.clientHeight ? start : element.scrollTop + (target.top + target.bottom - box.top - box.bottom) / 2;
    }
    if (target.left < box.left || target.right > box.right) element.scrollLeft += (target.left + target.right - box.left - box.right) / 2;
    if (element.scrollTop !== from || element.scrollLeft !== across) glideFrom(old, layout);
  }, [pickedKey, width, room, sources]); // eslint-disable-line react-hooks/exhaustive-deps -- 缩放时不跟着滚

  /* ---- 鼠标拖动 ---- */

  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  function startDrag(event: PointerEvent) {
    if (event.pointerType === 'mouse' && event.button === 0 && overflows) drag.current = { x: event.clientX, y: event.clientY, moved: false };
  }
  function moveDrag(event: PointerEvent) {
    const from = drag.current;
    if (!from) return;
    const [dx, dy] = [event.clientX - from.x, event.clientY - from.y];
    if (!from.moved && Math.hypot(dx, dy) < 5) return;
    if (!from.moved) event.currentTarget.setPointerCapture(event.pointerId);
    scroller.current!.scrollLeft -= dx;
    scroller.current!.scrollTop -= dy;
    drag.current = { x: event.clientX, y: event.clientY, moved: true };
  }
  function endDrag() {
    // 点击事件在松开之后才来，等它过去再清掉
    setTimeout(() => { drag.current = null; });
  }

  /* ---- 键盘 ---- */

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === '+' || event.key === '=' || event.key === '-' || event.key === '0') {
      event.preventDefault();
      if (event.key === '-') zoomOut();
      else if (event.key === '0') fit();
      else zoomIn();
      return;
    }
    const at = order.indexOf(focusKey);
    const next = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: order.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    Array.from(svg.current!.querySelectorAll<SVGGElement>('[data-key]')).find((item) => item.dataset.key === order[next])?.focus();
  }

  const counts = `${layout.messages.length} 条材料，${layout.lines.length} 条关系`;

  return (
    <div ref={frame} className={`graph-frame${laying === 'wait' ? ' graph-frame--wait' : ''}`}>
      <div
        ref={scroller}
        className={`graph-canvas${overflows ? ' graph-canvas--pan' : ''}${isTall ? ' graph-canvas--tall' : ''}`}
        style={{ height: cutAt }}
        onScroll={countBelow}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={(event) => {
          if (drag.current?.moved) event.stopPropagation();
        }}
      >
        <div className="graph-sheet" style={{ width: isTall ? layout.width * zoom : `${Math.max(1, zoom) * 100}%` }}>
          <svg
            ref={svg}
            data-testid="relation-graph"
            role="group"
            aria-label={`关系图谱：${counts}。用方向键移动，回车查看原文`}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            data-detail={zoom >= 0.86 ? 'all' : zoom >= 0.75 ? 'names' : 'none'}
            onKeyDown={onKeyDown}
          >
            <TransitMap model={model} layout={layout} view={view} focusKey={focusKey} onFocus={setFocused} onPick={onPick} timing={timing} picking={picking} />
          </svg>
        </div>
      </div>

      {isTall && sources.length > TALL_LIMIT + 1 ? (
        <button type="button" className="wb-btn wb-btn--small graph-more" aria-expanded={!folded} onClick={() => setShowAll(!showAll)}>
          {folded ? `画出全部 ${sources.length} 条材料` : `只画前 ${TALL_LIMIT} 条`}
        </button>
      ) : null}

      {cutAt ? (
        <button type="button" className="wb-btn wb-btn--small graph-more" onClick={scrollOn}>
          {below > 0 ? `下面还有 ${below} 条材料` : '回到第一条材料'}
        </button>
      ) : null}

      <div className="graph-foot">
        {legend}
        <div className="wb-seg graph-zoom" role="group" aria-label="缩放图谱">
          <button type="button" aria-label="缩小" disabled={!overflows} onClick={zoomOut}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M1 8h14" /></svg>
          </button>
          <button type="button" aria-label="放大" disabled={zoom >= MAX_ZOOM} onClick={zoomIn}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M1 8h14M8 1v14" /></svg>
          </button>
          {overflows || zoom >= 1
            ? <button type="button" disabled={!overflows && zoom === 1} onClick={fit}>看全图</button>
            : <button type="button" onClick={() => zoomTo(1)}>原大</button>}
        </div>
      </div>
    </div>
  );
}

export default GraphCanvas;
