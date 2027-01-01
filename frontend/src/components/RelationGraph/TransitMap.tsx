import { useState, type CSSProperties, type KeyboardEvent } from 'react';
import { relationMeta, relationStrokes } from '../../constants/colors';
import { routePath } from '../Marks/route';
import type { LayTiming } from './firstLay';
import type { MapLayout, Message, RelationLine, Station } from './layout';
import { percent, type MapModel } from './model';
import { fitText, nameRooms, textWidth } from './text';
import { relationSentence, type PickKind, type PickView } from './usePick';

interface TransitMapProps {
  model: MapModel;
  layout: MapLayout;
  view: PickView | null;
  /** 整张图只占一个 Tab 位，这是当前能停下的那一项 */
  focusKey: string;
  onFocus: (key: string) => void;
  onPick: (kind: PickKind, id: string) => void;
  /** 第一次铺线时才有：每条线什么时候画 */
  timing?: LayTiming;
  /** 这一次重画是因为用户点选了别的东西 */
  picking: boolean;
}

const points = (list: MapLayout['trunk'][number]) => routePath(list);

/** 从起点画到终点。只用在实线上，虚线和圆点线这样画图案会跟着跑，要用遮罩 */
const drawn = (style?: CSSProperties) => ({ pathLength: 1, style });

/** 选中的材料连到实体的蓝线，盖在浅蓝线上面。要不要画一遍在它第一次出现时就定下，之后重新排图不会再放。 */
function LitBranch({ d, width, animate, style }: { d: string; width: number; animate: boolean; style?: CSSProperties }) {
  const [motion, setMotion] = useState(animate ? drawn(style) : null);
  return (
    <path
      className={`graph-branch graph-branch--lit${motion ? ' graph-lay' : ''}`}
      d={d}
      strokeWidth={width}
      onAnimationEnd={() => setMotion(null)}
      {...motion}
    />
  );
}

/** 只管画。坐标由 layout.ts 算好，颜色的含义见 constants/colors.ts。 */
function TransitMap({ model, layout, view, focusKey, onFocus, onPick, timing, picking }: TransitMapProps) {
  const { vertical } = layout;
  const line = vertical ? 10 : 12;
  const r = vertical ? 10 : 12;
  /** 选中的圈和站之间的空隙。手机上主线贴着左边，空隙要小些才不出界 */
  const gap = vertical ? 7 : 8;
  const nameSize = vertical || layout.labelWidth < 118 ? 15 : 16;
  const relations = new Map(model.data.relations.map((relation) => [relation.id, relation]));
  const rooms = vertical ? null : nameRooms(
    layout.stations.map(({ key, entityId, x, nameY }) => ({ key, x, y: nameY, width: textWidth(model.entities.get(entityId)!.name, nameSize) })),
    layout.labelWidth,
    layout.width,
  );
  const isLit = (number: number) => view?.numbers.has(number) ?? false;

  const hit = (key: string, kind: PickKind, id: string, label: string) => ({
    'data-key': key,
    className: 'graph-hit',
    role: 'button',
    tabIndex: key === focusKey ? 0 : -1,
    'aria-label': label,
    'aria-pressed': view?.kind === kind && view.id === id,
    onFocus: () => onFocus(key),
    onClick: () => onPick(kind, id),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      onPick(kind, id);
    },
  });

  const drawRelation = ({ key, relationId, type, points: path, at }: RelationLine) => {
    const relation = relations.get(relationId)!;
    const meta = relationMeta(type);
    const size = vertical ? 13 : 14;
    const full = `${meta.label} ${percent(relation.confidence)}`;
    const text = [full, percent(relation.confidence)].find((option) => textWidth(option, size) <= at.room);
    const strokes = relationStrokes(type, line);
    const masked = timing && strokes.some((stroke) => stroke.strokeDasharray);
    const lay = timing && !masked ? { className: 'graph-lay', ...drawn(timing.get(key)) } : {};
    const maskId = `graph-mask-${key}`;
    return (
      <g key={key} {...hit(key, 'relation', relationId, `关系：${relationSentence(model, relation)}，${percent(relation.confidence)}`)}>
        <path className="graph-hit__area" d={points(path)} strokeWidth={vertical ? 40 : 34} />
        <path className="graph-halo" d={points(path)} strokeWidth={line + 14} />
        <path className="graph-halo graph-halo--gap" d={points(path)} strokeWidth={line + 6} />
        <path className="graph-under" d={points(path)} strokeWidth={line} />
        {masked ? (
          <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width={layout.width} height={layout.height}>
            <path className="graph-lay" d={points(path)} fill="none" stroke="#fff" strokeWidth={line + 2} {...drawn(timing.get(key))} />
          </mask>
        ) : null}
        <g mask={masked ? `url(#${maskId})` : undefined}>
          {strokes.map((stroke, i) => <path key={i} d={points(path)} fill="none" {...stroke} {...lay} />)}
        </g>
        {meta.arrow ? (
          <path
            className={timing ? 'graph-lay-arrow' : undefined}
            style={timing?.get(`${key}-arrow`)}
            d={`M${at.x - 3 * at.direction},${at.y - 4}l${5 * at.direction},4l${-5 * at.direction},4`}
            fill="none"
            stroke={meta.arrow}
            strokeWidth="2.6"
          />
        ) : null}
        {text ? <text className="graph-relation" x={at.x} y={at.textY} fontSize={size} fill={meta.text}>{text}</text> : null}
      </g>
    );
  };

  const drawMessage = ({ key, number, from, to, label, note }: Message) => {
    const name = number > 0 ? `材料 ${number}` : '没有出处';
    const lit = isLit(number);
    const width = to[0] - from[0] + 2 * r;
    const height = to[1] - from[1] + 2 * r;
    const nameWidth = textWidth(name, nameSize);
    // 每行第一站离左边很近，居中的字往右让一点，不能出界
    const inside = (at: { x: number; anchor: string }, textSize: number) => (at.anchor === 'middle' ? Math.max(at.x, textSize / 2) : at.x);
    const nameX = inside(label, nameWidth);
    const left = label.anchor === 'middle' ? nameX - nameWidth / 2 : nameX;
    return (
      <g key={key} data-lit={lit} {...hit(key, 'source', String(number), `${name}，看原文${note ? `。${note.text}` : ''}`)}>
        <rect
          className="graph-hit__area"
          x={Math.min(from[0] - 22, left - 4)}
          y={Math.min(from[1] - 22, label.y - 20)}
          width={Math.max(width + 20, vertical ? nameWidth + 40 : nameWidth + 8)}
          height={Math.max(height + 20, Math.abs(label.y - from[1]) + 28)}
        />
        <rect className="graph-halo" x={from[0] - r - gap} y={from[1] - r - gap} width={width + 2 * gap} height={height + 2 * gap} rx={r + gap} strokeWidth="4" />
        <rect className={`graph-stop${number > 0 ? '' : ' graph-stop--shut'}`} x={from[0] - r} y={from[1] - r} width={width} height={height} rx={r} strokeWidth="5" />
        <text className="graph-name graph-name--source" x={nameX} y={label.y} fontSize={nameSize} textAnchor={label.anchor}>{name}</text>
        {note ? <text className="graph-meta" x={inside(note, textWidth(note.text, 14))} y={note.y} fontSize="14" textAnchor={note.anchor}>{note.text}</text> : null}
      </g>
    );
  };

  const drawEntity = ({ key, entityId, x, y, nameY, metaY }: Station) => {
    const facts = model.entities.get(entityId)!;
    const isHigh = facts.risk === 'high';
    const isShared = facts.numbers.length > 1;
    const name = fitText(facts.name, nameSize, rooms?.get(key) ?? layout.labelWidth);
    // 红牌和小字作为一个整体居中。放不下时先去掉置信度，再截短
    const metaRoom = layout.labelWidth + 6 - (isHigh ? 42 : 0);
    const meta = textWidth(facts.meta, 14) <= metaRoom ? facts.meta : fitText(facts.typeLabel, 14, metaRoom);
    const metaLeft = x - (42 + textWidth(meta, 14)) / 2;
    const half = r + (isHigh ? 1 : 0);
    const reach = half + (isShared ? 7 : 0);
    const label = [
      facts.name,
      facts.typeLabel,
      ...(isHigh ? ['高危'] : []),
      ...(isShared ? [`出自材料 ${facts.numbers.join('、')}`] : []),
      `${facts.relations.length} 条关系`,
    ].join('，');
    const [top, bottom] = [Math.min(nameY - 18, y - 22), Math.max(metaY + 8, y + 22)];
    return (
      <g key={key} data-marked={view?.entityIds.has(entityId) ?? false} {...hit(key, 'entity', entityId, label)}>
        {name === facts.name ? null : <title>{facts.name}</title>}
        <rect className="graph-hit__area" x={x - layout.labelWidth / 2} y={top} width={layout.labelWidth} height={bottom - top} />
        <rect className="graph-halo" x={x - reach - gap} y={y - half - gap} width={2 * (reach + gap)} height={2 * (half + gap)} rx={half + gap} strokeWidth="4" />
        <rect
          className={`graph-stop${isHigh ? ' graph-stop--high' : ''}${facts.entity ? '' : ' graph-stop--shut'}`}
          x={x - reach} y={y - half} width={2 * reach} height={2 * half} rx={half} strokeWidth={isHigh ? 7 : 5}
        />
        <text className="graph-name" x={x} y={nameY} fontSize={nameSize} textAnchor="middle">{name}</text>
        {isHigh ? (
          <>
            <rect className="graph-high" x={metaLeft} y={metaY - 14} width="36" height="18" />
            <text className="graph-high__text" x={metaLeft + 18} y={metaY} fontSize="14" textAnchor="middle">高危</text>
            <text className="graph-meta" x={metaLeft + 42} y={metaY} fontSize="14">{meta}</text>
          </>
        ) : <text className="graph-meta" x={x} y={metaY} fontSize="14" textAnchor="middle">{meta}</text>}
      </g>
    );
  };

  const lay = timing ? ' graph-lay' : '';

  return (
    <>
      {layout.trunk.map((path, i) => (
        <path key={i} className={`graph-trunk${lay}`} d={points(path)} strokeWidth={line} {...(timing ? drawn(timing.get(`trunk-${i}`)) : null)} />
      ))}
      {layout.branches.map(({ key, number, points: path }) => (
        <path key={key} className={`graph-branch${number > 0 ? '' : ' graph-branch--shut'}${lay}`} d={points(path)} strokeWidth={line} {...(timing ? drawn(timing.get(key)) : null)} />
      ))}
      {/* 选中的最后画，蓝线才不会被旁边的浅蓝线压住 */}
      {layout.branches.filter(({ number }) => isLit(number)).map(({ key, points: path }) => (
        <LitBranch key={timing ? `${key}-lay` : key} d={points(path)} width={line} animate={picking || Boolean(timing)} style={timing?.get(key)} />
      ))}
      {/* 外面几排先画，靠里的盖在上面：岔口共用的那一小段才不会两种图案叠在一起 */}
      {[...layout.lines].reverse().map(drawRelation)}
      {layout.messages.map(drawMessage)}
      {layout.stations.map(drawEntity)}
    </>
  );
}

export default TransitMap;
