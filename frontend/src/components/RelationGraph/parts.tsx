import { memo } from 'react';
import { relationMeta, relationStrokes } from '../../constants/colors';
import { routePath } from '../Marks/route';
import { labelX } from './fit';
import type { Message, RelationLine, Station } from './layout';
import { messageName, type Pen } from './pen';
import { fitText, HIGH_TAG, NAME_MAX, NAME_SIZE, textWidth } from './text';
import './map.css';

/** 线路图上的一笔一画。「研判」的地图和报告里的图都用它们，样子只写在这里和 map.css。 */

/** 两个对象之间的线：一种关系一种颜色或花纹，箭头是方向。 */
export const RelationStroke = memo(function RelationStroke({
  item: { type, points, at },
  pen: { line, small, isOverview },
}: {
  item: RelationLine;
  pen: Pen;
}) {
  const { label, text, arrow } = relationMeta(type);
  const path = routePath(points);
  return (
    <>
      <path className="graph-under" d={path} strokeWidth={line} />
      {relationStrokes(type, line).map((stroke, i) => (
        <path key={i} d={path} fill="none" {...stroke} />
      ))}
      {arrow ? (
        <path
          d={`M${at.x - 3 * at.direction},${at.y - 4}l${5 * at.direction},4l${-5 * at.direction},4`}
          fill="none"
          stroke={arrow}
          strokeWidth="2.6"
        />
      ) : null}
      {!isOverview && textWidth(label, small) <= at.room ? (
        <text
          className="graph-relation"
          x={at.x}
          y={at.textY + (at.textY > at.y ? 1 : 0)}
          fontSize={small}
          fill={text}
        >
          {label}
        </text>
      ) : null}
    </>
  );
});

/** 材料的站，连着好几组时拉长成一条 */
export function MessageStop({
  item: { from, to },
  r,
  isQuiet,
}: {
  item: Message;
  r: number;
  isQuiet?: boolean;
}) {
  return (
    <rect
      className={`graph-stop${isQuiet ? ' graph-stop--quiet' : ''}`}
      x={from[0] - r}
      y={from[1] - r}
      width={to[0] - from[0] + 2 * r}
      height={to[1] - from[1] + 2 * r}
      rx={r}
      strokeWidth="5"
    />
  );
}

/** 材料的名字，和没有东西可画时旁边的话 */
export function MessageWords({
  item,
  pen,
  isQuiet,
}: {
  item: Message;
  pen: Pen;
  isQuiet?: boolean;
}) {
  const { label, note } = item;
  const { name, size, y } = messageName(item, pen);
  const x = labelX(item);
  return (
    <>
      <text
        className={`graph-name graph-name--source${isQuiet ? ' graph-name--quiet' : ''}`}
        x={x}
        y={y}
        fontSize={size}
        textAnchor={label.anchor}
      >
        {name}
      </text>
      {note && !pen.isOverview ? (
        <text
          className="graph-meta"
          x={note.anchor === 'middle' ? x : note.x}
          y={note.y}
          fontSize={pen.small}
          textAnchor={note.anchor}
        >
          {note.text}
        </text>
      ) : null}
    </>
  );
}

/** 一个账号、群或链接的站。高危的是红圈，出现在几条材料里的画宽一点。 */
export function EntityStop({
  item: { x, y },
  r,
  isHigh,
  isShared,
}: {
  item: Station;
  r: number;
  isHigh: boolean;
  isShared?: boolean;
}) {
  const half = r + (isHigh ? 1 : 0);
  const reach = half + (isShared ? 7 : 0);
  return (
    <rect
      className={`graph-stop${isHigh ? ' graph-stop--high' : ''}`}
      x={x - reach}
      y={y - half}
      width={2 * reach}
      height={2 * half}
      rx={half}
      strokeWidth={isHigh ? 7 : 5}
    />
  );
}

interface EntityWordsProps {
  item: Station;
  /** 小字的字号 */
  small: number;
  name: string;
  /** 名字下面的小字：「账号」「没写名字」 */
  beside: string;
  isHigh: boolean;
}

export function EntityWords({
  item: { x, y, nameY, metaY },
  small,
  name,
  beside,
  isHigh,
}: EntityWordsProps) {
  const isAbove = nameY < y;
  // 没有第二行字时，名字往站挪近一行
  const nameAt = !beside && !isHigh && isAbove ? metaY - 2 : nameY;
  const smallY = metaY + (isHigh ? (isAbove ? 2 : 4) : 0);
  const tag = isHigh ? HIGH_TAG.width + (beside ? HIGH_TAG.gap : 0) : 0;
  const left = x - (tag + textWidth(beside, small)) / 2;
  return (
    <>
      <text className="graph-name" x={x} y={nameAt} fontSize={NAME_SIZE} textAnchor="middle">
        {fitText(name, NAME_SIZE, NAME_MAX)}
      </text>
      {isHigh ? (
        <>
          <rect
            className="graph-high"
            x={left}
            y={smallY - 15}
            width={HIGH_TAG.width}
            height="19"
          />
          <text
            className="graph-high__text"
            x={left + HIGH_TAG.width / 2}
            y={smallY}
            fontSize={small}
            textAnchor="middle"
          >
            高危
          </text>
        </>
      ) : null}
      <text
        className="graph-meta"
        x={isHigh ? left + tag : x}
        y={smallY}
        fontSize={small}
        textAnchor={isHigh ? 'start' : 'middle'}
      >
        {beside}
      </text>
    </>
  );
}
