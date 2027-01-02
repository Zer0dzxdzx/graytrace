import { buildGroups, type Group } from './groups';
import type { MapLayout, MapSource, Point, WidthOf } from './layout';

const TRUNK_X = 20;
const CENTER_X = 96;
/** 相邻两支的距离。上一支的名称写在线的上方，最后一支写在下方，所以最后一格可以窄些 */
const ARM_GAP = 83;
const LAST_ARM_GAP = 56;
/** 上一组的名称写在线下、这一组的写在线上时，中间多留一点 */
const FACING_GAP = 20;

export function tallLayout(sources: MapSource[], width: number, widthOf: WidthOf): MapLayout {
  const endX = width - 60;
  const layout: MapLayout = {
    width,
    height: 0,
    vertical: true,
    rows: [],
    trunk: [],
    branches: [],
    messages: [],
    stations: [],
    lines: [],
  };
  const trunkYs: number[] = [];
  let y = 24;
  let endsBelow = false;

  for (const source of sources) {
    const { number, note } = source;
    const key = `m${number}-0`;
    const groups = [
      ...buildGroups(source.relations, 2),
      ...(source.loose ?? []).map((center): Group => ({ center, arms: [] })),
    ];
    const facing = (group?: Group) =>
      endsBelow && group && group.arms.length > 1 ? FACING_GAP : 0;
    y += facing(groups[0]);
    const from: Point = [TRUNK_X, y];
    let to = from;
    if (number > 0) trunkYs.push(y);

    groups.forEach((group, groupIndex) => {
      if (groupIndex > 0) y += facing(group);
      const groupKey = `${key}-${groupIndex}`;
      const centerY = y + 40;
      to = [TRUNK_X, y];
      layout.branches.push({
        key: groupKey,
        number,
        points: [to, [TRUNK_X + 40, centerY], [CENTER_X, centerY]],
      });
      layout.stations.push({
        key: `${groupKey}-s0`,
        entityId: group.center,
        number,
        x: CENTER_X,
        y: centerY,
        half: widthOf(group.center) / 2,
        nameY: centerY + 32,
        metaY: centerY + 50,
      });

      let armY = centerY;
      group.arms.forEach(([hop], i) => {
        const isLast = i === group.arms.length - 1;
        if (i > 0) armY += isLast ? LAST_ARM_GAP : ARM_GAP;
        const forked = group.arms.length > 1;
        const riser = CENTER_X + 72;
        const points: Point[] =
          i === 0
            ? [
                [CENTER_X, armY],
                [endX, armY],
              ]
            : [
                [CENTER_X, centerY],
                [riser - 20, centerY],
                [riser, centerY + 20],
                [riser, armY - 20],
                [riser + 20, armY],
                [endX, armY],
              ];
        const clear = forked ? riser + 20 : CENTER_X;
        layout.lines.push({
          key: `${groupKey}-r${hop.relation.id}`,
          relationId: hop.relation.id,
          type: hop.relation.type,
          number,
          points,
          at: {
            x: (clear + endX) / 2,
            y: armY,
            direction: hop.relation.source === group.center ? 1 : -1,
            textY: armY - 13,
            room: endX - clear - 16,
          },
        });
        layout.stations.push({
          key: `${groupKey}-s${i + 1}`,
          entityId: hop.entityId,
          number,
          x: endX,
          y: armY,
          half: widthOf(hop.entityId) / 2,
          nameY: armY + (isLast ? 32 : -50),
          metaY: armY + (isLast ? 50 : -32),
        });
      });
      y = Math.max(centerY, armY) + 52 + 30;
      endsBelow = group.arms.length > 0;
    });

    layout.messages.push({
      key,
      number,
      from,
      to,
      label: { x: TRUNK_X + 22, y: from[1] + 6, anchor: 'start' },
      note:
        note && groups.length === 0
          ? { x: TRUNK_X + 88, y: from[1] + 6, anchor: 'start', text: note }
          : undefined,
    });
    if (groups.length === 0) {
      y += 50;
      endsBelow = false;
    }
  }

  if (trunkYs.length > 0)
    layout.trunk.push([
      [TRUNK_X, trunkYs[0]],
      [TRUNK_X, trunkYs[trunkYs.length - 1]],
    ]);
  layout.height = Math.max(0, y - 26);
  return layout;
}
