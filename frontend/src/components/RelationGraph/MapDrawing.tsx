import { memo } from 'react';
import { isHighEntity } from '../../case/buildCase';
import type { CaseEntity, CaseRelation, CaseView } from '../../case/types';
import { relationMeta } from '../../constants/colors';
import { routePath } from '../Marks/route';
import { labelX } from './fit';
import type { MapLayout, Message, RelationLine, Station } from './layout';
import type { MapMatch } from './match';
import { EntityStop, EntityWords, MessageStop, MessageWords, RelationStroke } from './parts';
import { messageName, penFor, type Pen } from './pen';
import { fitText, NAME_MAX, NAME_SIZE, textWidth } from './text';

const faintClass = (isFaint: boolean) => (isFaint ? ' graph-hit--faint' : '');

interface LineProps {
  item: RelationLine;
  pen: Pen;
  isFaint: boolean;
}

const Line = memo(function Line({ item, pen, isFaint }: LineProps) {
  return (
    <g className={`graph-hit${faintClass(isFaint)}`} data-n={item.number}>
      <path className="graph-hit__area" d={routePath(item.points)} strokeWidth={pen.touch} />
      <RelationStroke item={item} pen={pen} />
    </g>
  );
});

interface SourceProps {
  item: Message;
  pen: Pen;
  label: string;
  isLit: boolean;
  isFaint: boolean;
}

/** 一条材料一站，也是键盘能停的地方：整张图只占一个 Tab 位。 */
const Source = memo(function Source({ item, pen, label, isLit, isFaint }: SourceProps) {
  const { number, from, to, note } = item;
  const halo = pen.r + 8;
  const reach = Math.max(halo, pen.touch / 2);
  const { name, size, y } = messageName(item, pen);
  const nameWidth = textWidth(name, size);
  const nameLeft = item.label.anchor === 'middle' ? labelX(item) - nameWidth / 2 : item.label.x;
  const left = Math.min(from[0] - halo, nameLeft);
  const top = Math.min(from[1] - reach, y - size);
  return (
    <g
      className={`graph-hit graph-hit--source${faintClass(isFaint)}`}
      data-n={number}
      data-lit={isLit}
      role="button"
      tabIndex={isLit ? 0 : -1}
      aria-label={label}
      aria-pressed={isLit}
    >
      <rect
        className="graph-hit__area"
        x={left}
        y={top}
        width={Math.max(to[0] + halo, nameLeft + nameWidth) - left}
        height={Math.max(to[1] + reach, y + 8, note?.y ?? 0) - top}
      />
      <rect
        className="graph-halo"
        x={from[0] - halo}
        y={from[1] - halo}
        width={to[0] - from[0] + 2 * halo}
        height={to[1] - from[1] + 2 * halo}
        rx={halo}
        strokeWidth="4"
      />
      <MessageStop item={item} r={pen.r} />
      <MessageWords item={item} pen={pen} />
    </g>
  );
});

interface TargetProps {
  item: Station;
  pen: Pen;
  name: string;
  beside: string;
  isHigh: boolean;
  /** 出现在几条材料里 */
  isShared: boolean;
  isFaint: boolean;
}

/** 一个账号、群或链接。图上写不全的，鼠标停一下看得到全名。 */
const Target = memo(function Target({
  item,
  pen,
  name,
  beside,
  isHigh,
  isShared,
  isFaint,
}: TargetProps) {
  const { number, x, y, half, nameY, metaY } = item;
  const isCut = pen.isOverview || fitText(name, NAME_SIZE, NAME_MAX) !== name;
  const reach = Math.max(half, 24);
  const [top, bottom] = [Math.min(nameY - 18, y - 22), Math.max(metaY + 8, y + 22)];
  return (
    <g className={`graph-hit${faintClass(isFaint)}`} data-n={number}>
      {isCut ? <title>{name}</title> : null}
      <rect
        className="graph-hit__area"
        x={x - reach}
        y={top}
        width={2 * reach}
        height={bottom - top}
      />
      <EntityStop item={item} r={pen.r} isHigh={isHigh} isShared={isShared} />
      {pen.isOverview ? null : (
        <EntityWords item={item} small={pen.small} name={name} beside={beside} isHigh={isHigh} />
      )}
    </g>
  );
});

/** 读屏念的一站：「材料 3，诈骗引流，高危，待确认。wx_****abc 引流至 某个群」 */
function stopLabel(
  message: string,
  relations: CaseRelation[],
  nameOf: (entityId: string) => string,
): string {
  const links = relations.map(
    (relation) =>
      `${nameOf(relation.sourceEntityId)} ${relationMeta(relation.relationType).label} ${nameOf(relation.targetEntityId)}`,
  );
  return [message, ...links].join('。');
}

interface MapDrawingProps {
  view: CaseView;
  layout: MapLayout;
  scale: number;
  selected: number;
  match: MapMatch | null;
  /** 一条材料用一句话怎么说 */
  describe: (n: number) => string;
  /** 刚换了一条，选中的支线要当着人画一遍 */
  isNew: boolean;
}

/** 只管画。坐标由 layout.ts 算好，颜色的含义见 constants/colors.ts。 */
function MapDrawing({ view, layout, scale, selected, match, describe, isNew }: MapDrawingProps) {
  const pen = penFor(layout, scale);
  const entities = new Map(
    view.entities.map((entity): [string, CaseEntity] => [entity.id, entity]),
  );
  const nameOf = (id: string) => entities.get(id)!.name;
  const relations = new Map(view.relations.map((relation) => [relation.id, relation]));
  const drawnUnder = (n: number) =>
    layout.lines
      .filter(({ number }) => number === n)
      .map(({ relationId }) => relations.get(relationId)!);

  return (
    <>
      {layout.trunk.map((points, i) => (
        <path key={i} className="graph-trunk" d={routePath(points)} strokeWidth={pen.line} />
      ))}
      {layout.branches.map(({ key, number, points }) => (
        <path
          key={key}
          className={`graph-branch${match && !match.messages.has(number) ? ' graph-branch--faint' : ''}`}
          d={routePath(points)}
          strokeWidth={pen.line}
        />
      ))}
      {/* 选中的最后画，蓝线才不会被旁边的浅蓝线压住 */}
      {layout.branches
        .filter(({ number }) => number === selected)
        .map(({ key, points }) => (
          <path
            key={key}
            className={`graph-branch graph-branch--lit${isNew ? ' graph-branch--new' : ''}`}
            d={routePath(points)}
            strokeWidth={pen.line}
            pathLength={1}
          />
        ))}
      {/* 外面几排先画，靠里的盖在上面：岔口共用的那一小段才不会两种图案叠在一起 */}
      {[...layout.lines].reverse().map((item) => (
        <Line
          key={item.key}
          item={item}
          pen={pen}
          isFaint={match !== null && !match.relations.has(item.relationId)}
        />
      ))}
      {layout.messages.map((item) => (
        <Source
          key={item.key}
          item={item}
          pen={pen}
          label={stopLabel(describe(item.number), drawnUnder(item.number), nameOf)}
          isLit={item.number === selected}
          isFaint={match !== null && !match.messages.has(item.number) && item.number !== selected}
        />
      ))}
      {layout.stations.map((item) => {
        const entity = entities.get(item.entityId)!;
        return (
          <Target
            key={item.key}
            item={item}
            pen={pen}
            name={entity.name}
            beside={entity.beside}
            isHigh={isHighEntity(view, entity)}
            isShared={entity.messages.length > 1}
            isFaint={match !== null && !match.entities.has(item.entityId)}
          />
        );
      })}
    </>
  );
}

export default MapDrawing;
