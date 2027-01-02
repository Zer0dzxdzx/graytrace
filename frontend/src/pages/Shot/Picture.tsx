import { useEffect, useRef, type CSSProperties } from 'react';
import type { Box } from '../../utils/chatBubbles';
import { isOpen, type Line } from './lines';

interface PictureProps {
  picture: { url: string; width: number; height: number };
  /** 留下的文字，顺序就是编号。还没认出来时不写 */
  lines?: readonly Line[];
  picked?: Line;
  onPick?: (id: number) => void;
}

interface Frame {
  box: Box;
  /** 拆成两条的，指着同一个地方 */
  lines: Array<{ line: Line; n: number }>;
}

/** 框和字之间留一点空 */
const ROOM = 0.01;
/** 框的外面还有这么宽，才放得下编号 */
const NUMBER_ROOM = 0.09;

function framesOf(lines: readonly Line[]): Frame[] {
  const frames = new Map<Box, Frame>();
  lines.forEach((line, i) => {
    if (!line.box) return;
    const frame = frames.get(line.box) ?? { box: line.box, lines: [] };
    frame.lines.push({ line, n: i + 1 });
    frames.set(line.box, frame);
  });
  return [...frames.values()];
}

const percent = (part: number, whole: number) => `${(part / whole) * 100}%`;

function placeOf(box: Box, { width, height }: PictureProps['picture']): CSSProperties {
  const room = width * ROOM;
  return {
    left: percent(box.x - room, width),
    top: percent(box.y - room, height),
    width: percent(box.width + room * 2, width),
    height: percent(box.height + room * 2, height),
  };
}

/** 编号挂在没有头像的那一边；没地方就放进框里 */
function numberPlace({ box, lines }: Frame, width: number): string | undefined {
  const isRight = lines[0].line.side === 'right';
  const room = isRight ? box.x : width - box.x - box.width;
  if (room < width * NUMBER_ROOM) return 'is-inside';
  return isRight ? 'is-left' : undefined;
}

function nameOf({ lines }: Frame, picked: Line | undefined): string {
  const isPicked = lines.some(({ line }) => line === picked);
  return [
    'shot-frame',
    isPicked && 'is-picked',
    lines.some(({ line }) => isOpen(line)) && 'is-open',
  ]
    .filter(Boolean)
    .join(' ');
}

/** 截图和上面的框。点框看文字，选中的框自己滚到能看见的地方。 */
function Picture({ picture, lines = [], picked, onPick }: PictureProps) {
  const box = useRef<HTMLDivElement>(null);
  const { width, height, url } = picture;

  // 只滚图自己的框，不带着整页动
  const middle = picked?.box ? (picked.box.y + picked.box.height / 2) / height : null;
  useEffect(() => {
    const { current } = box;
    if (current && middle !== null)
      current.scrollTop = middle * current.scrollHeight - current.clientHeight / 2;
  }, [middle, url]);

  return (
    <div ref={box} className="shot-picture">
      {/* 先按比例留好高度：换图时不用等图下载完，框和滚动的位置就是对的 */}
      <div className="shot-picture__in" style={{ aspectRatio: `${width} / ${height}` }}>
        <img src={url} alt="要核对的聊天截图" />
        {framesOf(lines).map((frame) => {
          const { lines: here } = frame;
          // 同一个框里有几条，再点一下就换下一条
          const next = here[(here.findIndex(({ line }) => line === picked) + 1) % here.length];
          return (
            <button
              key={here[0].line.id}
              type="button"
              className={nameOf(frame, picked)}
              style={placeOf(frame.box, picture)}
              aria-label={`图上第 ${here.map(({ n }) => n).join('、')} 条`}
              aria-pressed={here.some(({ line }) => line === picked)}
              onClick={() => onPick?.(next.line.id)}
            >
              <i className={numberPlace(frame, width)}>{here.map(({ n }) => n).join('、')}</i>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default Picture;
