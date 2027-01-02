import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CaseView } from '../../../case/types';
import { routePath } from '../../../components/Marks/route';
import { planPage, type MapPlan } from '../../../components/RelationGraph/fit';
import {
  EntityStop,
  EntityWords,
  MessageStop,
  MessageWords,
  RelationStroke,
} from '../../../components/RelationGraph/parts';
import { penFor } from '../../../components/RelationGraph/pen';
import { entityWidth } from '../../../components/RelationGraph/text';
import type { Reviewed } from '../shared/reviewed';
import { reportSources, slicesOf, type ReportSources, type Slice } from './reportSources';

interface MapSliceProps {
  map: ReportSources;
  plan: MapPlan;
  slice: Slice;
}

/** 图的一段。只画这一段里有的，别的段不重复画。 */
function MapSlice({ map, plan, slice: { top, bottom } }: MapSliceProps) {
  const { layout, bounds, scale } = plan;
  const pen = penFor(layout, scale);
  const isHere = (y: number) => layout.vertical || (y >= top && y < bottom);
  return (
    <svg
      viewBox={`${bounds.left} ${top} ${bounds.width} ${bottom - top}`}
      width={Math.round(bounds.width * scale)}
      height={Math.round((bottom - top) * scale)}
      aria-hidden="true"
    >
      {[...layout.trunk.map((points, i) => ({ key: `trunk-${i}`, points })), ...layout.branches]
        .filter(({ points: [[, y]] }) => isHere(y))
        .map(({ key, points }) => (
          <path key={key} className="graph-trunk" d={routePath(points)} strokeWidth={pen.line} />
        ))}
      {/* 外面几排先画，靠里的盖在上面：岔口共用的那一小段才不会两种图案叠在一起 */}
      {layout.lines
        .filter(({ at }) => isHere(at.y))
        .reverse()
        .map((line) => (
          <RelationStroke key={line.key} item={line} pen={pen} />
        ))}
      {layout.messages
        .filter(({ from }) => isHere(from[1]))
        .map((message) => {
          const isQuiet = map.quiet.has(message.number);
          return (
            <g key={message.key}>
              <MessageStop item={message} r={pen.r} isQuiet={isQuiet} />
              <MessageWords item={message} pen={pen} isQuiet={isQuiet} />
            </g>
          );
        })}
      {layout.stations
        .filter(({ y }) => isHere(y))
        .map((station) => {
          const entity = map.entities.get(station.entityId)!;
          return (
            <g key={station.key}>
              <EntityStop item={station} r={pen.r} isHigh={entity.isHigh} />
              <EntityWords item={station} small={pen.small} {...entity} />
            </g>
          );
        })}
    </svg>
  );
}

interface DrawnMapProps {
  view: CaseView;
  reviewed: Reviewed;
  width: number;
  /** 太大时先只露开头。打印时不收 */
  canFold?: boolean;
}

/** 按给定的宽度画。页面上先量好宽度，打印时用纸的宽度。 */
export function DrawnMap({ view, reviewed, width, canFold = false }: DrawnMapProps) {
  const [isOpen, setOpen] = useState(false);
  const map = useMemo(() => reportSources(view, reviewed), [view, reviewed]);
  const plan = useMemo(
    () => planPage(map.sources, (id) => entityWidth(map.entities.get(id)!), width),
    [map, width],
  );

  const folded = slicesOf(plan.layout, true);
  const whole = slicesOf(plan.layout, false);
  const isLong = folded.at(-1)!.bottom < whole.at(-1)!.bottom;
  return (
    <>
      <div
        className="rp-map"
        role="img"
        aria-label="确认过的材料连出的关系图，每条连线在下面的证据里都写着"
      >
        {(canFold && !isOpen ? folded : whole).map((slice) => (
          <MapSlice key={slice.top} map={map} plan={plan} slice={slice} />
        ))}
      </div>
      {map.hidden > 0 ? <p className="ui-hint">没写进报告的 {map.hidden} 条没有画。</p> : null}
      {canFold && isLong ? (
        <button
          type="button"
          className="ui-link rp-more"
          aria-expanded={isOpen}
          onClick={() => setOpen(!isOpen)}
        >
          {isOpen ? '只看开头' : '看整张图'}
        </button>
      ) : null}
    </>
  );
}

/** 量不到宽度时用的，比如测试里 */
const USUAL_WIDTH = 900;

/** 报告标题下面的关系图。只能看，不能点；要点着看去「研判」。 */
function ReportMap({ view, reviewed }: Pick<DrawnMapProps, 'view' | 'reviewed'>) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const measure = () => setWidth(box.current!.clientWidth || USUAL_WIDTH);
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  return (
    <div ref={box} className="rp-plan">
      {width > 0 ? <DrawnMap view={view} reviewed={reviewed} width={width} canFold /> : null}
    </div>
  );
}

export default ReportMap;
