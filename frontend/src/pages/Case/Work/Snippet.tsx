import { useRef, type CSSProperties } from 'react';
import type { CasePicture } from '../../../store/analysisStore';
import type { Box } from '../../../utils/chatBubbles';

/** 太窄的气泡连旁边的空白一起截，不然放大以后是糊的 */
const LEAST_WIDTH = 300;

/** 从截图里截哪一块 */
function regionOf({ width: full }: CasePicture, { x, y, width, height }: Box): Box {
  const wide = Math.min(full, Math.max(width, LEAST_WIDTH));
  return { x: Math.min(Math.max(0, x - (wide - width) / 2), full - wide), y, width: wide, height };
}

/** 整张图当背景，只露出这一块 */
function windowOnto({ url, width, height }: CasePicture, region: Box): CSSProperties {
  const at = (from: number, size: number, full: number) =>
    full > size ? `${(from / (full - size)) * 100}%` : '0';
  return {
    aspectRatio: `${region.width} / ${region.height}`,
    backgroundImage: `url("${url}")`,
    backgroundSize: `${(width / region.width) * 100}% auto`,
    backgroundPosition: `${at(region.x, region.width, width)} ${at(region.y, region.height, height)}`,
  };
}

const percent = (part: number, full: number) => `${(part / full) * 100}%`;

/** 这一条在大图上的框，四周留一点 */
function frameOn({ width, height }: CasePicture, box: Box): CSSProperties {
  return {
    left: percent(box.x - 5, width),
    top: percent(box.y - 5, height),
    width: percent(box.width + 10, width),
    height: percent(box.height + 10, height),
  };
}

interface SnippetProps {
  picture: CasePicture;
  box: Box;
  /** 「截图第 2 条」 */
  label: string;
}

/** 这条材料在截图里的样子。点开看整张图，这一条画了框。 */
function Snippet({ picture, box, label }: SnippetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLSpanElement>(null);

  function open() {
    dialog.current!.showModal();
    frame.current!.scrollIntoView({ block: 'center' });
  }

  return (
    <>
      <button type="button" className="work-shot" onClick={open}>
        <span className="work-shot__cut" style={windowOnto(picture, regionOf(picture, box))} />
        <span className="work-shot__label">{label}，点开看大图</span>
      </button>
      {/* 看大图时按 1、2 不能判到下面那条 */}
      <dialog
        ref={dialog}
        className="work-picture"
        aria-label={label}
        onKeyDown={(event) => event.stopPropagation()}
        onClick={({ target, currentTarget }) => {
          if (target === currentTarget) currentTarget.close();
        }}
      >
        <form method="dialog">
          <b>{label}</b>
          <button type="submit" className="ui-btn">
            关掉
          </button>
        </form>
        <div className="work-picture__full">
          <img
            src={picture.url}
            width={picture.width}
            height={picture.height}
            alt="上传的聊天截图，号码已涂黑"
          />
          <span ref={frame} style={frameOn(picture, box)} />
        </div>
      </dialog>
    </>
  );
}

export default Snippet;
