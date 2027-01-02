import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import type { CaseView } from '../../case/types';
import Icon from '../Icon';
import { play, useChanged } from '../Marks/motion';
import {
  cutAt,
  LEAST_ZOOM,
  MOST_ZOOM,
  planMap,
  planOverview,
  READABLE,
  scrollFor,
  zoomAround,
  type MapPlan,
  type Room,
} from './fit';
import MapDrawing from './MapDrawing';
import type { MapMatch } from './match';
import { mapSources } from './sources';
import { entityWidth } from './text';
import { usePan, usePinch } from './usePan';
import { useRoom } from './useRoom';

/** 手机上材料多的时候先画前几条，选中的那条总会画出来 */
const FOLD_AT = 8;
const ZOOM_STEP = 1.25;
const GLIDE_MS = 220;

/** null 是刚好能看清的大小，all 是看全图 */
type Zoom = number | 'all' | null;

/** 图露在哪里、多大。位置从地图的框算起：画布高矮会变，不能拿来比。换了位置，就从这里滑到新的位置 */
interface Spot {
  plan: MapPlan;
  scale: number;
  left: number;
  top: number;
}

interface SightOptions extends Pick<Spot, 'plan' | 'scale'> {
  room: Room;
  /** 让哪一条露在眼前 */
  shown: number;
  /** 下面放不下时，不从字的中间切断 */
  canCut: boolean;
}

/** 换一条、放大、缩小以后画布滚到哪里，都滑过去，不是一下跳过去。返回上面、下面还有没有没露出来的。 */
function useSight(
  scroller: RefObject<HTMLDivElement>,
  svg: RefObject<SVGSVGElement>,
  { plan, scale, room, shown, canCut }: SightOptions,
) {
  const [hidden, setHidden] = useState({ isAbove: false, isBelow: false });
  const last = useRef<Spot | null>(null);

  const look = () => {
    const { scrollTop, scrollHeight, clientHeight } = scroller.current!;
    const [isAbove, isBelow] = [scrollTop > 4, scrollHeight - scrollTop - clientHeight > 12];
    setHidden((old) =>
      old.isAbove === isAbove && old.isBelow === isBelow ? old : { isAbove, isBelow },
    );
  };
  const remember = () => {
    const [frame, box] = [
      scroller.current!.parentElement!.getBoundingClientRect(),
      svg.current!.getBoundingClientRect(),
    ];
    last.current = { plan, scale, left: box.left - frame.left, top: box.top - frame.top };
  };

  useLayoutEffect(() => {
    const element = scroller.current!;
    const old = last.current?.plan === plan ? last.current : null;
    if (room.height !== Infinity) {
      const sight = {
        ...room,
        left: old ? element.scrollLeft : 0,
        top: old ? element.scrollTop : 0,
      };
      const isZooming = old !== null && old.scale !== scale;
      const next = isZooming
        ? zoomAround(plan, old.scale, scale, sight, shown)
        : scrollFor(plan, scale, sight, shown);
      const height = canCut ? cutAt(plan, scale, room, next.top) : undefined;
      element.style.maxHeight = height ? `${height}px` : '';
      element.scrollLeft = next.left;
      element.scrollTop = next.top;
    } else element.style.cssText = '';
    remember();
    if (old) glide(svg.current!, old, last.current!, room.height);
    look();
  }, [plan, scale, room, shown, canCut]); // eslint-disable-line react-hooks/exhaustive-deps -- 人自己滚动以后不拉回来

  return {
    hidden,
    onScroll: () => {
      remember();
      look();
    },
  };
}

/** 从原来的样子滑到现在的样子。隔得太远就不滑，滑过去也看不清。 */
function glide(svg: SVGSVGElement, old: Spot, now: Spot, height: number) {
  const [dx, dy, grown] = [old.left - now.left, old.top - now.top, old.scale / now.scale];
  const isStill = Math.abs(dx) < 1 && Math.abs(dy) < 1 && grown === 1;
  if (isStill || Math.abs(dy) > height * 2) return;
  play(svg, { transform: [`translate(${dx}px, ${dy}px) scale(${grown})`, 'none'] }, GLIDE_MS);
}

interface ZoomButtonsProps {
  /** 不能再放大了 */
  isMost: boolean;
  /** 整张图都在眼前，不用再缩 */
  isWhole: boolean;
  onZoom: (isCloser: boolean) => void;
  onShowAll: () => void;
}

/** 按了没用的写 aria-disabled，不真的禁用：刚按过的按钮不会丢掉焦点。 */
function ZoomButtons({ isMost, isWhole, onZoom, onShowAll }: ZoomButtonsProps) {
  return (
    <div className="graph-zoom" role="group" aria-label="地图大小">
      <button type="button" aria-label="放大" aria-disabled={isMost} onClick={() => onZoom(true)}>
        <Icon name="plus" />
      </button>
      <button type="button" aria-label="缩小" aria-disabled={isWhole} onClick={() => onZoom(false)}>
        <Icon name="minus" />
      </button>
      <button type="button" aria-disabled={isWhole} onClick={onShowAll}>
        看全图
      </button>
    </div>
  );
}

const STEPS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/** 方向键换到图上的前一条、后一条材料 */
function neighbour(numbers: number[], selected: number, key: string): number | undefined {
  if (key === 'Home') return numbers[0];
  if (key === 'End') return numbers.at(-1);
  return key in STEPS ? numbers[numbers.indexOf(selected) + STEPS[key]] : undefined;
}

interface CaseMapProps {
  view: CaseView;
  /** 选中的材料编号 */
  selected: number;
  match: MapMatch | null;
  describe: (n: number) => string;
  onPick: (n: number) => void;
  legend: ReactNode;
  /** 图例后面的一句话：搜到几个 */
  note?: string;
}

/** 线路图：一条材料一站，账号、群和链接从站上岔出去。点图上任何一处，都是选中它出自的那条材料。 */
function CaseMap({ view, selected, match, describe, onPick, legend, note }: CaseMapProps) {
  const frame = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const room = useRoom(frame);
  const isPhone = room.height === Infinity;
  const [zoom, setZoom] = useState<Zoom>(null);
  const [isUnfolded, setUnfolded] = useState(false);
  const isNew = useChanged(selected);

  // 一个案件的分析结果不会再变，判断和处置都不影响怎么画
  const [sources] = useState(() => mapSources(view));
  const [widths] = useState(
    () => new Map(view.entities.map((entity) => [entity.id, entityWidth(entity)])),
  );
  const canFold = isPhone && sources.length > FOLD_AT + 1;
  const drawn = useMemo(
    () =>
      canFold && !isUnfolded
        ? sources.filter(({ number }, i) => i < FOLD_AT || number === selected)
        : sources,
    [canFold, isUnfolded, selected, sources],
  );
  const isOverview = zoom === 'all';
  const plan = useMemo(
    () => (isOverview ? planOverview : planMap)(drawn, (id) => widths.get(id)!, room),
    [drawn, isOverview, widths, room],
  );
  const { layout, bounds } = plan;
  const scale = typeof zoom === 'number' ? zoom : plan.scale;

  // 选中的那条不在筛选结果里时，先让人看到第一个符合的
  const shown =
    match && match.messages.size > 0 && !match.messages.has(selected)
      ? Math.min(...match.messages)
      : selected;
  const { hidden, onScroll } = useSight(scroller, svg, {
    plan,
    scale,
    room,
    shown,
    canCut: typeof zoom !== 'number',
  });

  const isWhole =
    bounds.width * scale <= room.width + 1 && bounds.height * scale <= room.height + 1;
  function zoomBy(isCloser: boolean) {
    if (!isCloser && isWhole) return;
    // 看全图时字看不清，放大一下就回到看得清的大小
    if (isCloser && isOverview && scale < READABLE) setZoom(null);
    else
      setZoom(
        Math.min(MOST_ZOOM, Math.max(LEAST_ZOOM, isCloser ? scale * ZOOM_STEP : scale / ZOOM_STEP)),
      );
  }
  const { hasDragged, ...pan } = usePan(scroller);
  usePinch(scroller, zoomBy);

  useEffect(() => {
    if (svg.current!.contains(document.activeElement))
      svg.current!.querySelector<SVGGElement>('[data-lit="true"]')?.focus({ preventScroll: true });
  }, [selected]);

  function pick(event: MouseEvent<SVGSVGElement>) {
    const hit = (event.target as Element).closest<SVGGElement>('[data-n]');
    if (hit && !hasDragged()) onPick(Number(hit.dataset.n));
  }

  function press(event: KeyboardEvent) {
    const next = neighbour(
      layout.messages.map(({ number }) => number),
      selected,
      event.key,
    );
    if (next === undefined) return;
    event.preventDefault();
    onPick(next);
  }

  return (
    <>
      <div ref={frame} className="graph-room">
        <div
          ref={scroller}
          className="graph-canvas"
          data-above={hidden.isAbove || undefined}
          data-below={hidden.isBelow || undefined}
          onScroll={onScroll}
          {...pan}
        >
          <div
            className="graph-middle"
            style={isPhone ? undefined : { width: room.width, minHeight: room.height }}
          >
            <div className="graph-sheet">
              <svg
                ref={svg}
                role="group"
                aria-label={`地图：${layout.messages.length} 条材料，${layout.lines.length} 条连线。按方向键换一条材料`}
                viewBox={`${bounds.left} ${bounds.top} ${bounds.width} ${bounds.height}`}
                width={Math.floor(bounds.width * scale)}
                height={Math.floor(bounds.height * scale)}
                onClick={pick}
                onKeyDown={press}
              >
                <MapDrawing
                  view={view}
                  layout={layout}
                  scale={scale}
                  selected={selected}
                  match={match}
                  describe={describe}
                  isNew={isNew}
                />
              </svg>
            </div>
          </div>
        </div>
        {canFold ? (
          <button
            type="button"
            className="ui-btn graph-more"
            aria-expanded={isUnfolded}
            onClick={() => setUnfolded(!isUnfolded)}
          >
            {isUnfolded ? `只画前 ${FOLD_AT} 条` : `再画 ${sources.length - drawn.length} 条`}
          </button>
        ) : null}
      </div>
      <div className="graph-foot">
        {legend}
        <p className="graph-tail" role="status">
          {note || (hidden.isBelow ? '往下还有' : '')}
        </p>
        <ZoomButtons
          isMost={scale >= MOST_ZOOM}
          isWhole={isWhole}
          onZoom={zoomBy}
          onShowAll={() => setZoom('all')}
        />
      </div>
    </>
  );
}

export default CaseMap;
